const measures=[
 ['precipitation_mm','Precipitation','mm'],
 ['high_c','High','°C'],['low_c','Low','°C'],['wind_max_kmh','Peak hourly wind','km/h']
];

export function spread(values){
 const numbers=values.filter(Number.isFinite);
 if(!numbers.length)return {text:'—',count:0};
 const low=Math.min(...numbers),high=Math.max(...numbers);
 return {text:low===high?String(low):low+' to '+high,count:numbers.length};
}
export function wettestPeriod(model,time){
 const periods=model.six_hour.slice(0,4);
 if(periods.length!==4||periods.some(p=>!Number.isFinite(p.precipitation_mm)))return 'Incomplete first day';
 const peak=Math.max(...periods.map(p=>p.precipitation_mm));
 if(peak===0)return '0 mm in all four windows';
 const ties=periods.filter(p=>p.precipitation_mm===peak);
 const w=ties[0];
 return peak+' mm · '+time(w.start)+' – '+time(w.end)+(ties.length>1?' (first of '+ties.length+' equal peaks)':'');
}
export function forecastBrief(e,time){
 const d=e.data,place=e.location;
 const rows=d.models.map(m=>m.daily[0]);
 const facts=measures.map(([key,label,unit])=>{
   const s=spread(rows.map(r=>r[key]));
   return label+' '+(s.count?s.text+' '+unit+' ('+s.count+'/'+rows.length+' models)':'unavailable');
 });
 return [
   place.name+', '+place.province+' · point forecast at '+place.lat+', '+place.lon,
   time(rows[0].start)+' to '+time(rows[0].end),
   ...facts,
   'Ranges show available model outputs, not probabilities. Precipitation includes snow water equivalent. No flood or impact prediction.',
   'PRISM calculations from '+d.models.map(m=>m.name).join(', ')+' via Open-Meteo (CC BY 4.0). Retrieved '+time(e.source.retrieved_at)+'.',
   'Check current PMD and NDMA bulletins before publishing. https://prism-pakistan.vercel.app/newsroom?location='+encodeURIComponent(place.slug)
 ].join('\n');
}

export async function newsroom(root,{locations,slug,client,esc,time,fmt,realNow,force,current,select}){
 const point=locations.find(l=>l.slug===slug);
 const path='outlook?location='+encodeURIComponent(slug);
 const requested=new URLSearchParams(location.search).get('location');
 if(requested!==null&&requested!==slug){
   root.innerHTML='<div class="error-box">Unknown place. <a href="/newsroom">Choose a registered location ↗</a></div>';
   return;
 }
 if(!requested)history.replaceState(null,'','/newsroom?location='+encodeURIComponent(slug));
 const sorted=[...locations].sort((a,b)=>a.name.localeCompare(b.name));
 root.innerHTML=`<div class="newsroom">
  <div class="nr-tools"><label>Reference point
    <select aria-label="Briefing location">${sorted.map(l=>`<option value="${esc(l.slug)}" ${l.slug===slug?'selected':''}>${esc(l.name)} · ${esc(l.province)}</option>`).join('')}</select></label>
    <a class="button" href="/forecast?location=${esc(slug)}">Hourly forecast ↗</a>
    <a class="button" href="/compare?places=${esc(slug)},${slug==='karachi'?'lahore':'karachi'}">Compare places ↗</a>
  </div>
  <aside class="nr-official"><strong>Before publishing</strong> Check the area and validity period in the original bulletin. PRISM cannot predict earthquakes or confirm flooding.
    <div><a href="https://weather.gov.pk/">PMD weather ↗</a> <a href="https://ffd.pmd.gov.pk/">Flood Forecasting Division ↗</a> <a href="https://ndma.gov.pk/advisories/search">NDMA advisories ↗</a></div>
  </aside>
  <div class="nr-grid">
   <div><section class="panel nr-main" data-feed="outlook">Loading 72-hour forecast…</section>
    <section class="panel nr-card"><h3>Nearby airport observation</h3><div data-feed="station">Checking NOAA observations…</div></section>
   </div>
   <div>
    <section class="panel nr-card"><small>NATIONAL · NDMA</small><h3>Official publications</h3><div data-feed="ndma">Checking the advisory index…</div></section>
    <section class="panel nr-card"><small>CAMS · OPEN-METEO</small><h3>Modelled air quality</h3><div data-feed="air">Checking air quality…</div></section>
    <section class="panel nr-card"><small>PAKISTAN · GDACS</small><h3>Disaster reports</h3><div data-feed="gdacs">Checking reports…</div></section>
    <section class="panel nr-card"><small>REGIONAL · USGS</small><h3>Recorded earthquakes</h3><div data-feed="usgs">Checking the catalogue…</div></section>
   </div>
  </div>
  <p>National and regional reports are independent of your place selection. A missing report does not establish safety. <a href="/alerts">Explore hazard reports ↗</a></p>
 </div>`;
 root.querySelector('select').onchange=e=>select(e.target.value);
 const feed=id=>root.querySelector('[data-feed="'+id+'"]');
 const stamp=e=>`<p class="nr-time">Retrieved ${time(e.source.retrieved_at)}</p>`;
 const row=(href,title,detail)=>`<a class="nr-item" href="${esc(href)}" target="_blank" rel="noopener noreferrer"><strong>${esc(title)} ↗</strong><span>${esc(detail)}</span></a>`;
 async function load(id,url,display,retry=force){
   const el=feed(id);
   try{
     const e=await client.get(url,retry);
     if(!current())return;
     if(e.ok){display(el,e);return;}
     el.innerHTML='<p>Unavailable · '+esc(e.error?.code)+'</p>';
   }catch{
     if(!current())return;
     el.innerHTML='<p>Could not retrieve this feed.</p>';
   }
   const button=document.createElement('button');
   button.className='button';button.textContent='Retry';
   button.onclick=()=>{el.textContent='Checking…';load(id,url,display,true);};
   el.append(button);
   if(id==='outlook')el.insertAdjacentHTML('beforeend',' <a href="/forecast?location='+esc(slug)+'">Open hourly forecast ↗</a>');
 }
 function outlookPanel(el,e){
   const d=e.data,models=d.models;
   if(e.location.slug!==slug||Date.parse(d.window_start)<=realNow())throw Error('Forecast period has started');
   const brief=forecastBrief(e,time);
   const first=models[0].daily[0];
   const bounds=measures.map(([key,label,unit])=>{
     const s=spread(models.map(m=>m.daily[0][key]));
     return `<div><span>${label}</span><strong>${s.text} <i>${s.count?unit:''}</i></strong><small>${s.count} of ${models.length} models</small></div>`;
   }).join('');
   el.innerHTML=`<div class="nr-summary"><small>FIRST 24 HOURS · MODEL RANGE</small>
    <h2>${esc(point.name)}</h2><p>${time(first.start)} – ${time(first.end)}</p>
    <div class="nr-values">${bounds}</div>
    <p>These ranges show how the models differ. They do not give the probability of an event. Precipitation includes snow water equivalent.</p>
    <small>Retrieved ${time(e.source.retrieved_at)} · Model issue times unavailable</small></div>
    <div class="nr-detail"><div class="nr-actions"><button class="button primary" data-copy>Copy sourced brief</button><button class="button" data-print>Print</button><a class="button" href="/api/public/v1/${esc(path)}">JSON ↗</a></div>
    <div data-copy-result role="status"></div>
    <h3>When could precipitation peak?</h3>
    <p>Highest six-hour total in the first 24 hours, by model. The timing can change with each forecast.</p>
    ${models.map(m=>`<div class="nr-peak"><strong>${esc(m.name)}</strong><span>${esc(wettestPeriod(m,time))}</span></div>`).join('')}
    <h3>Next 72 hours</h3>
    <div class="nr-actions"><select aria-label="Forecast metric">${measures.map(([key,label,unit])=>`<option value="${key}">${label} (${unit})</option>`).join('')}</select>
    <select aria-label="Forecast interval"><option value="six_hour">6-hour windows</option><option value="daily">24-hour windows</option></select></div>
    <div class="nr-table"></div>
    <p>A dash means at least one required reading is missing. Wind shows hourly speeds at 10 metres, excluding gusts. All times are Pakistan Standard Time.</p>
    <p>PRISM calculations for ${esc(point.lat)}, ${esc(point.lon)} using ${models.map(m=>`<a href="${esc(m.url)}">${esc(m.name)}</a>`).join(', ')} through <a href="https://open-meteo.com/en/docs">Open-Meteo</a> · CC BY 4.0. The three models share one delivery service.</p></div>`;
   const [metric,interval]=el.querySelectorAll('select');
   function table(){
     const key=metric.value,period=interval.value;
     const windows=models[0][period];
     const local=t=>new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Karachi',hourCycle:'h23'});
     const title=metric.selectedOptions[0].textContent;
     el.querySelector('.nr-table').innerHTML=`<table><caption>${esc(title)} · PKT</caption><thead><tr><th scope="col">From → until</th>${models.map(m=>`<th scope="col">${esc(m.name)}</th>`).join('')}</tr></thead>
      <tbody>${windows.map((w,i)=>{
        const values=models.map(m=>m[period][i][key]);
        const peak=Math.max(...values.filter(Number.isFinite));
        return `<tr><th scope="row">${local(w.start)}<br>→ ${local(w.end)}</th>${values.map(v=>`<td class="${v===peak&&peak>0&&key==='precipitation_mm'?'nr-wet':''}">${fmt(v)}</td>`).join('')}</tr>`;
      }).join('')}</tbody></table>`;
   }
   metric.onchange=interval.onchange=table;table();
   el.querySelector('[data-print]').onclick=()=>window.print();
   el.querySelector('[data-copy]').onclick=async()=>{
     const status=el.querySelector('[data-copy-result]');
     if(realNow()>=Date.parse(first.start)){status.textContent='Refresh the briefing before copying.';return;}
     try{await navigator.clipboard.writeText(brief);status.textContent='Brief copied with sources and forecast times.';}
     catch{const field=document.createElement('textarea');field.readOnly=true;field.value=brief;field.setAttribute('aria-label','Brief for manual copying');status.replaceChildren(field);field.select();}
   };
 }
 await Promise.all([
   load('outlook',path,outlookPanel),
   load('station','observed-weather?location='+slug,(el,e)=>{
     const {latest,station}=e.data;
     const old=realNow()-Date.parse(latest.observed_at)>90*60000;
     el.innerHTML=`<strong>${old?'Older report · ':''}${esc(station.id)} · ${fmt(station.distance_km)} km from the point</strong>
      <p>${time(latest.observed_at)} · ${Number.isFinite(latest.temperature_c)?fmt(latest.temperature_c)+' °C':'Temperature unavailable'} · ${latest.rain_reported?'Rain reported':'No rain code in this report'}</p>
      <a href="https://aviationweather.gov/data/metar/">NOAA Aviation Weather Center ↗</a>${stamp(e)}`;
   }),
   load('air','air-quality?location='+slug,(el,e)=>{
     const t=Date.parse(e.source.updated_at);
     if(!Number.isFinite(t)||t>realNow()+3600000||[e.data.us_aqi,e.data.pm25,e.data.pm10].some(v=>!Number.isFinite(v)||v<0))throw Error('Invalid air data');
     el.innerHTML=`<strong>${esc(point.name)} · US AQI ${fmt(e.data.us_aqi,0)}</strong>
       <p>PM2.5 ${fmt(e.data.pm25)} µg/m³ · PM10 ${fmt(e.data.pm10)} µg/m³</p>
       <p>${realNow()-t>90*60000?'Older model value · ':''}${time(e.source.updated_at)}. This is a model estimate at the selected point. No ground sensor is used.</p>
       <a href="https://open-meteo.com/en/docs/air-quality-api">CAMS via Open-Meteo ↗</a>${stamp(e)}`;
   }),
   load('ndma','advisories',(el,e)=>{
     el.innerHTML='<p>Publication dates only. Open each PDF to verify where and when it applies.</p>'+e.data.advisories.slice(0,3).map(a=>row(a.url,a.title,a.published_date+' · PDF')).join('')+stamp(e);
   }),
   load('gdacs','gdacs',(el,e)=>{
     el.innerHTML='<p>Events naming Pakistan in the past seven days. Locations can be outside Pakistan.</p>'+
       (e.data.events.slice(0,3).map(a=>row(a.url,a.name,'Updated '+time(a.updated_at))).join('')||'<p>No matching reports returned.</p>')+
       (e.data.complete?'':'<p>Partial search results.</p>')+stamp(e);
   }),
   load('usgs','earthquakes',(el,e)=>{
     el.innerHTML='<p>Past seven days · M2.5 and above, including neighbouring areas.</p>'+
       (e.data.events.slice(0,3).map(a=>row(/^https:\/\/earthquake\.usgs\.gov\//.test(a.url)?a.url:'https://earthquake.usgs.gov/','M'+fmt(a.magnitude)+' · '+a.place,time(a.time))).join('')||'<p>No matching earthquakes returned.</p>')+stamp(e);
   })
 ]);
}
