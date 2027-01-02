const fields = {
 precipitation_mm:['Rainfall','mm'],
 max_temperature_c:['High','°C'],
 min_temperature_c:['Low','°C'],
 max_feels_like_c:['Feels like · high','°C'],
 max_gust_kmh:['Peak gust','km/h'],
 max_rain_probability_pct:['Peak rain chance','%']
};
const palette=['#146955','#315dc1','#a44812','#774799'];
const dateLabel=iso=>new Date(iso).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'Asia/Karachi'});

export function comparisonCSV(report){
 const columns=['place','latitude','longitude','start_utc','end_utc',...Object.keys(fields),'source','retrieved_utc','error'];
 const rows=report.rows.flatMap(r=>(r.windows??[null]).map(w=>[
   r.location.slug,r.location.lat,r.location.lon,w?.start,w?.end,...Object.keys(fields).map(k=>w?.[k]),
   r.source.id,r.source.retrieved_at,r.error?.code
 ]));
 return [columns,...rows].map(row=>row.join(',')).join('\r\n')+'\r\n';
}

export async function comparePage(root,{locations,saved,client,esc,time,fmt,force,current}){
 const params=new URLSearchParams(location.search);
 const known=new Map(locations.map(l=>[l.slug,l]));
 const requested=params.get('places')?.split(',')??[];
 const valid=requested.length>=2&&requested.length<=4&&requested.every(id=>known.has(id))&&new Set(requested).size===requested.length;
 let ids=valid?requested:[...new Set([...saved,'lahore','karachi','islamabad'])].slice(0,3);
 let metric=Object.hasOwn(fields,params.get('metric'))?params.get('metric'):'precipitation_mm';
 const sorted=[...locations].sort((a,b)=>a.name.localeCompare(b.name));
 root.innerHTML='<section class="cmp"><div class="cmp-picker"></div><div class="cmp-body"></div></section>';
 if(params.has('places')&&!valid){
   const notice=document.createElement('p');
   notice.textContent='This link contains invalid or duplicate places. Showing the default selection.';
   root.prepend(notice);
 }
 const picker=root.querySelector('.cmp-picker'),body=root.querySelector('.cmp-body');
 let sequence=0,report;
 function sync(){
   history.replaceState(null,'','/compare?places='+ids.join(',')+'&metric='+metric);
 }
 function controls(){
   picker.innerHTML=ids.map((id,i)=>`<label style="--accent:${palette[i]}">Place ${i+1}
    <select aria-label="Place ${i+1}">${sorted.map(l=>`<option value="${esc(l.slug)}" ${id===l.slug?'selected':ids.includes(l.slug)?'disabled':''}>${esc(l.name)} · ${esc(l.province)}</option>`).join('')}</select>
    ${ids.length>2?`<button aria-label="Remove ${esc(known.get(id).name)}">×</button>`:''}</label>`).join('')+
    (ids.length<4?'<button class="button cmp-add">+ Add place</button>':'');
   picker.querySelectorAll('select').forEach((el,i)=>el.onchange=()=>{ids[i]=el.value;load();});
   picker.querySelectorAll('label button').forEach((el,i)=>el.onclick=()=>{ids.splice(i,1);load();});
   const add=picker.querySelector('.cmp-add');
   if(add)add.onclick=()=>{ids.push([...saved,'peshawar','quetta','multan','karachi','lahore'].find(id=>known.has(id)&&!ids.includes(id)));load();};
 }
 function draw(){
   const {rows,available,window_start}=report;
   const [label,unit]=fields[metric];
   const windows=rows.find(r=>r.windows)?.windows??[];
   const values=rows.flatMap(r=>r.windows?.map(w=>w[metric])??[]).filter(Number.isFinite);
   const lo=Math.min(0,...values),hi=Math.max(0,...values),span=hi-lo||1;
   const y=v=>136-(v-lo)*114/span;
   const bars=windows.map((w,j)=>`<div class="cmp-day"><svg viewBox="0 0 100 148" aria-hidden="true">
      <path d="M0 ${y(0)}h100" stroke="#aabdb5"/>
      ${rows.map((r,i)=>{
        const v=r.windows?.[j][metric],x=50+(i-(rows.length-1)/2)*21;
        if(!Number.isFinite(v))return `<text x="${x}" y="80" text-anchor="middle">–</text>`;
        return `<rect x="${x-8}" y="${Math.min(y(0),y(v))-Number(v===0)}" width="16" height="${Math.max(2,Math.abs(y(0)-y(v)))}" rx="2" fill="${palette[i]}"><title>${esc(r.location.name)} · ${fmt(v)} ${unit}</title></rect>`;
      }).join('')}</svg><strong>${dateLabel(w.start)}</strong></div>`).join('');
   body.innerHTML=`<section class="panel cmp-report"><div class="cmp-head"><div><small>OPEN-METEO · POINT FORECASTS</small><h2>${label} (${unit})</h2></div>
     <select aria-label="Compare measurement">${Object.entries(fields).map(([key,[name]])=>`<option value="${key}" ${metric===key?'selected':''}>${name}</option>`).join('')}</select></div>
     <p>${available} of ${ids.length} forecasts available · 24-hour windows starting ${time(window_start)}</p>
     ${available<ids.length?`<p role="status">${rows.filter(r=>r.error).map(r=>esc(r.location.name)+' · '+esc(r.error.code)).join(' / ')} <button class="button cmp-retry">Retry missing data</button></p>`:''}
     <div class="cmp-key">${rows.map((r,i)=>`<a style="--accent:${palette[i]}" href="/forecast?location=${esc(r.location.slug)}">${esc(r.location.name)} ↗</a>`).join('')}</div>
     ${available?`<div class="cmp-plot">${bars}</div>
     <div class="table-wrap"><table aria-label="${label} in ${unit}"><thead><tr><th>Place</th>${windows.map(w=>`<th>${dateLabel(w.start)}</th>`).join('')}</tr></thead>
     <tbody>${rows.map((r,i)=>`<tr><th scope="row" style="color:${palette[i]}">${esc(r.location.name)}</th>${windows.map((w,j)=>`<td>${fmt(r.windows?.[j][metric])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:''}
     <p>Each date marks the start of a rolling day. A dash means incomplete data. Zero is a reported model value.</p>
     <div class="cmp-actions"><button class="button primary cmp-download">Download all metrics · CSV</button><a class="button" href="/api/public/v1/compare?places=${ids.join(',')}">View API ↗</a><button class="button cmp-link">Copy comparison link</button></div>
     <details><summary>Sources and retrieval times</summary>${rows.map(r=>`<p>${esc(r.location.name)} · ${esc(r.location.lat)}, ${esc(r.location.lon)} · ${esc(r.source.name)} · ${r.error?'Request failed':'Retrieved'} ${time(r.source.retrieved_at)}</p>`).join('')}<a href="https://open-meteo.com/en/docs">Open-Meteo · CC BY 4.0 ↗</a></details></section>`;
   body.querySelector('select').onchange=e=>{metric=e.target.value;sync();draw();body.querySelector('select').focus();};
   body.querySelector('.cmp-download').onclick=()=>{
     const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([comparisonCSV(report)],{type:'text/csv'}));
     a.download='prism-'+ids.join('-')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
   };
   body.querySelector('.cmp-link').onclick=async e=>{
     const btn=e.currentTarget;
     try{await navigator.clipboard.writeText(location.href);btn.textContent='Link copied';}
     catch{btn.textContent='Copy the address from your browser';}
   };
 }
 async function load(refresh=false){
   const epoch=++sequence;
   controls();sync();
   body.innerHTML='<div class="loading-state">Aligning seven days of forecasts…</div>';
   try{
     const next=await client.get('compare?places='+ids.join(','),refresh);
     if(!current()||epoch!==sequence)return;
     report=next;draw();
   }catch{
     if(!current()||epoch!==sequence)return;
     body.innerHTML='<div class="error-box">Comparison unavailable. <button class="button cmp-retry">Try again</button></div>';
   }

 }
 body.addEventListener('click',event=>{if(event.target.closest('.cmp-retry'))load(true);});
 await load(force);
}
