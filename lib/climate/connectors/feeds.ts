import { outlook } from './outlook.ts';
import { airportWeather, riverRegistry, riverStation } from './observations.ts';
import { ndma } from './advisories.ts';
import { population, infrastructure } from './spatial.ts';
import { detailedForecast } from './forecast.ts';
import { dailyArchive } from './archive.ts';
import { gdacs, chirps } from './extended.ts';
import { BaseConnector, FeedError, numeric, series } from './base.ts';
import type { SourceSpec } from '../envelope.ts';
function spec(id: string, name: string, url: string, tier: 1|2|3|4, family: string, methodology: string, temporal_kind: SourceSpec['temporal_kind'] = 'observation', stale_after_minutes = 90): SourceSpec { const endpoints:Record<string,string>={'open-meteo-weather':'https://api.open-meteo.com/v1/forecast','open-meteo-flood':'https://flood-api.open-meteo.com/v1/flood','open-meteo-air':'https://air-quality-api.open-meteo.com/v1/air-quality',elevation:'https://api.open-meteo.com/v1/elevation',usgs:'https://earthquake.usgs.gov/fdsnws/event/1/query',rainviewer:'https://api.rainviewer.com/public/weather-maps.json',noaa:'https://services.swpc.noaa.gov/json/planetary_k_index_1m.json','noaa-goes':'https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json',reliefweb:'https://api.reliefweb.int/v2/reports',firms:'https://firms.modaps.eosdis.nasa.gov/data/active_fire/suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_South_Asia_24h.csv',eonet:'https://eonet.gsfc.nasa.gov/api/v3/events',openaq:'https://api.openaq.org/v3/locations',power:'https://power.larc.nasa.gov/api/temporal/daily/point'};return { id, name, url, endpoint:endpoints[id], tier, family, methodology, temporal_kind, stale_after_minutes, license: id.startsWith('open-meteo') ? 'CC BY 4.0; free API subject to non-commercial limits' : 'Provider terms; see linked source' }; }
function coords(a: Record<string, unknown>) { const lat = numeric(a.lat, 'latitude'), lon = numeric(a.lon, 'longitude'); if (lat < 23.5 || lat > 37.5 || lon < 60.5 || lon > 78) throw new FeedError('INVALID_COORDINATES','Outside the Pakistan monitoring bounding box'); return `latitude=${lat}&longitude=${lon}`; }
export interface Weather { temp_c: number; rain_past_24h_mm: number | null; past_rain_kind: 'modelled'; window_start:string; precipitation_semantics:string; rain_next_24h_mm: number; rain_next_7d_mm: number; peak_hourly_next_48h_mm: number; soil_moisture: number; hours: { time: string; rain: number; temp: number }[]; }
export class WeatherConnector extends BaseConnector<Weather> {
  constructor() { super(spec('open-meteo-weather','Open-Meteo Weather','https://open-meteo.com/en/docs',3,'numerical-weather-models','Numerical weather forecast. UTC windows are anchored to request time, not array index. Forecast valid time is not model issuance time.','forecast')); }
  protected async load(args: Record<string, unknown>) {
    const raw = await this.json(`https://api.open-meteo.com/v1/forecast?${coords(args)}&hourly=precipitation,temperature_2m,soil_moisture_0_to_7cm&past_days=1&forecast_days=8&timezone=UTC&timeformat=unixtime`);
    const h = raw.hourly; if (!h || raw.hourly_units?.precipitation !== 'mm' || raw.hourly_units?.temperature_2m !== '°C') throw new FeedError('INVALID_UNITS','Weather response units do not match the contract');
    const times = series(h.time,'hourly time'), rain = series(h.precipitation,'precipitation'), temps = series(h.temperature_2m,'temperature'), soil = series(h.soil_moisture_0_to_7cm,'soil moisture');
    if ([rain, temps, soil].some(s => s.length !== times.length)) throw new FeedError('INVALID_PAYLOAD','Hourly arrays have inconsistent lengths');
    const now = Math.floor(Date.now()/1000/3600)*3600; const indexes = times.map((t,i) => ({ t,i })).filter(x => x.t > now && x.t <= now + 7*86400);
    if (indexes.length < 168) throw new FeedError('NO_COVERAGE','Incomplete seven-day forecast window');
    const current=times.indexOf(now);const first=current>=0?current:indexes[0].i;
    if (new Set(times).size !== times.length || times.some((t,i)=>i>0 && t-times[i-1]!==3600) || rain.some(v=>v<0) || soil.some(v=>v<0||v>1)) throw new FeedError('INVALID_PAYLOAD','Weather values or hourly cadence are invalid');
    const past = times.map((t,i)=>({t,i})).filter(x=>x.t>now-86400&&x.t<=now);
    return { updated_at: new Date(times[first]*1000).toISOString(), data: { temp_c: temps[first], rain_past_24h_mm: past.length===24?past.reduce((sum,x)=>sum+rain[x.i],0):null, past_rain_kind:'modelled', soil_moisture: soil[first], rain_next_24h_mm: indexes.filter(x => x.t <= now+86400).reduce((s,x)=>s+rain[x.i],0), rain_next_7d_mm: indexes.reduce((s,x)=>s+rain[x.i],0), peak_hourly_next_48h_mm: Math.max(...indexes.filter(x=>x.t<=now+48*3600).map(x=>rain[x.i])), window_start:new Date(now*1000).toISOString(), precipitation_semantics:'Each hourly timestamp ends the preceding-hour accumulation', hours: indexes.map(x=>({time:new Date(x.t*1000).toISOString(),rain:rain[x.i],temp:temps[x.i]})) } };
  }
}
export class FloodConnector extends BaseConnector<{ discharge_cms:number;peak_7d_cms:number;return_period:null;trend:string;change_24h_pct:number|null;peak_change_pct:number|null;model_day:string;model_grid:{lat:number;lon:number}|null;requested_point:{lat:number;lon:number};all_zero:boolean;update_cadence:string;days:{time:string;discharge:number;period:string}[] }> {
 constructor(){super(spec('open-meteo-flood','GloFAS · Open-Meteo Flood','https://open-meteo.com/en/docs/flood-api',3,'glofas','Daily modelled discharge, seven-day hindcast and seven-day forecast for the largest river in a 5 km area. Trends describe model output, not a flood warning or gauge reading.','forecast',1440));}
 protected async load(a:Record<string,unknown>){
  const r=await this.json(`https://flood-api.open-meteo.com/v1/flood?${coords(a)}&daily=river_discharge&forecast_days=7&past_days=7&timezone=GMT`);
  if(r.daily_units?.river_discharge!=='m³/s')throw new FeedError('INVALID_UNITS','Discharge unit must be m³/s');
  const values=series(r.daily?.river_discharge,'river discharge'),dates=r.daily?.time;
  if(!Array.isArray(dates)||dates.length!==values.length||values.some(v=>v<0)||dates.some((d:any)=>typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)))throw new FeedError('INVALID_PAYLOAD','Invalid discharge dates or values');
  const today=new Date().toISOString().slice(0,10),index=dates.indexOf(today);
  if(index<0)throw new FeedError('NO_COVERAGE','No model discharge for the current UTC day');
  const future=values.slice(index,index+7);if(future.length<7)throw new FeedError('NO_COVERAGE','Incomplete discharge outlook');
  if(dates.some((d:any,i:number)=>i>0&&Date.parse(d+'T00:00:00Z')-Date.parse(dates[i-1]+'T00:00:00Z')!==86400000))throw new FeedError('INVALID_PAYLOAD','Discharge days must be consecutive UTC dates');
  const current=values[index],previous=index>0?values[index-1]:null,allZero=values.every(v=>v===0);
  const modelGrid=typeof r.latitude==='number'&&Number.isFinite(r.latitude)&&Math.abs(r.latitude)<=90&&typeof r.longitude==='number'&&Number.isFinite(r.longitude)&&Math.abs(r.longitude)<=180?{lat:r.latitude,lon:r.longitude}:null;
  const change=previous!==null&&previous>0?(current-previous)/previous*100:null,peak=Math.max(...future);
  return {updated_at:null,data:{discharge_cms:current,peak_7d_cms:peak,return_period:null,model_day:today,model_grid:modelGrid,requested_point:{lat:Number(a.lat),lon:Number(a.lon)},all_zero:allZero,update_cadence:'Daily provider model updates; not live gauge telemetry',change_24h_pct:change,peak_change_pct:current>0?(peak-current)/current*100:null,trend:allZero?'no modelled flow':previous===null?'comparison unavailable':previous===0?(current===0?'steady':'rising from zero'):change!>5?'rising':change!< -5?'falling':'steady',days:values.map((v,i)=>({time:dates[i],discharge:v,period:dates[i]<today?'hindcast':'forecast'}))}};
 }
}
export class AirConnector extends BaseConnector<{ pm25: number; pm10: number; us_aqi: number }> {
 constructor() { super(spec('open-meteo-air','CAMS · Open-Meteo Air','https://open-meteo.com/en/docs/air-quality-api',3,'cams','Modelled surface air quality; not a physical ground monitor.','forecast')); }
 protected async load(a: Record<string, unknown>) { const r=await this.json(`https://air-quality-api.open-meteo.com/v1/air-quality?${coords(a)}&current=pm2_5,pm10,us_aqi&timezone=UTC`); if(r.current_units?.pm2_5!=='μg/m³') throw new FeedError('INVALID_UNITS','PM2.5 units do not match'); return {updated_at: r.current?.time ? r.current.time+'Z':null,data:{pm25:numeric(r.current?.pm2_5,'PM2.5'),pm10:numeric(r.current?.pm10,'PM10'),us_aqi:numeric(r.current?.us_aqi,'US AQI')}}; }
}
export class ElevationConnector extends BaseConnector<{ elevation_m: number; slope: null }> {
 constructor(){ super(spec('elevation','Copernicus DEM · Open-Meteo','https://open-meteo.com/en/docs/elevation-api',3,'copernicus-dem','Single-point terrain elevation; slope cannot be derived from a single sample.','static',525600)); }
 protected async load(a: Record<string,unknown>){ const r=await this.json(`https://api.open-meteo.com/v1/elevation?${coords(a)}`);return {updated_at:null,data:{elevation_m:numeric(r.elevation?.[0],'elevation'),slope:null}}; }
}
export class QuakeConnector extends BaseConnector<{ events: { id:string; magnitude:number; depth_km:number; lat:number; lon:number; place:string; time:string; url:string }[] }> {
 constructor(){super(spec('usgs','USGS Earthquake Hazards','https://earthquake.usgs.gov',1,'usgs','Instrument-derived events within a rectangular monitoring area; includes cross-border events. No geographic district attribution.', 'observation',15));}
 protected async load(){const start=new Date(Date.now()-7*86400000).toISOString();const r=await this.json(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=2.5&minlatitude=23.5&maxlatitude=37.5&minlongitude=60.5&maxlongitude=78&limit=50&starttime=${start}&orderby=time`);if(!Array.isArray(r.features))throw new FeedError('INVALID_PAYLOAD','Missing seismic event collection');return {updated_at:new Date(numeric(r.metadata?.generated,'catalog generation time')).toISOString(),data:{events:r.features.map((e:any)=>({id:String(e.id),magnitude:numeric(e.properties?.mag,'magnitude'),depth_km:numeric(e.geometry?.coordinates?.[2],'depth'),lon:numeric(e.geometry?.coordinates?.[0],'longitude'),lat:numeric(e.geometry?.coordinates?.[1],'latitude'),place:String(e.properties?.place??'Unspecified'),time:new Date(numeric(e.properties?.time,'event time')).toISOString(),url:String(e.properties?.url)}))}};}
}
export class RadarConnector extends BaseConnector<{ host:string; frames:{time:number;path:string}[]; nowcast_available:false; note:string }> {
 constructor(){super(spec('rainviewer','RainViewer Radar','https://www.rainviewer.com/api/transition-faq.html',2,'radar-networks','Past radar tile metadata only. Local coverage is not guaranteed. Public nowcast discontinued January 2026.','observation',20));}
 protected async load(){const r=await this.json('https://api.rainviewer.com/public/weather-maps.json');if(!Array.isArray(r.radar?.past)||!r.radar.past.length)throw new FeedError('NO_COVERAGE','No past radar frames returned');if(typeof r.host!=='string'||!r.host.startsWith('https://'))throw new FeedError('INVALID_PAYLOAD','Invalid radar tile host');const frames=r.radar.past.map((f:any)=>({time:numeric(f.time,'radar time'),path:String(f.path)}));return {updated_at:new Date(frames[frames.length-1].time*1000).toISOString(),data:{host:r.host,frames,nowcast_available:false,note:'Radar tiles do not establish numeric rainfall or Pakistan coverage.'}};}
}
export class SpaceConnector extends BaseConnector<{ kp: number; time: string }> {
 constructor(){super(spec('noaa','NOAA Space Weather','https://www.swpc.noaa.gov',1,'noaa','Estimated three-hour planetary Kp index refreshed every minute. Global geomagnetic context; not a local climate hazard.','observation',15),{ttl:60_000,timeout:4_000,retries:1,threshold:5,cooldown:60_000});}
 protected async load(){const r=await this.json('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json');if(!Array.isArray(r)||!r.length)throw new FeedError('NO_COVERAGE','No Kp records');const latest=r.at(-1);return {updated_at:new Date(String(latest.time_tag).endsWith('Z')?latest.time_tag:latest.time_tag+'Z').toISOString(),data:{kp:numeric(latest.kp_index,'Kp index'),time:new Date(String(latest.time_tag).endsWith('Z')?latest.time_tag:latest.time_tag+'Z').toISOString()}};}
}
export class SolarConnector extends BaseConnector<{channels:{energy:string;flux_w_m2:number;observed_flux_w_m2:number;satellite:number;observed_at:string}[];record_count:number;note:string}> {
 constructor(transport:typeof fetch=fetch){super(spec('noaa-goes','NOAA SWPC · GOES Solar X-rays','https://www.swpc.noaa.gov/products/goes-x-ray-flux',1,'noaa-goes','GOES primary satellite one-minute X-ray averages in two wavelength bands. Corrected and observed flux remain separate; flagged electron-contaminated records are excluded. Global solar context, not a Pakistan flood alert.','observation',15),{ttl:60000,timeout:6000,retries:1,threshold:5,cooldown:60000},transport);}
 protected async load(){
  const raw=await this.json('https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json');
  if(!Array.isArray(raw)||!raw.length)throw new FeedError('NO_COVERAGE','No GOES X-ray records returned');
  const selected=raw.filter((row:any)=>['0.05-0.4nm','0.1-0.8nm'].includes(row.energy));
  if(selected.some((row:any)=>typeof row.electron_contaminaton!=='boolean'))throw new FeedError('INVALID_PAYLOAD','GOES contamination flags are missing');
  const records=selected.filter((row:any)=>row.electron_contaminaton===false).map((row:any)=>{
   if(typeof row.time_tag!=='string'||!row.time_tag.endsWith('Z')||!Number.isFinite(Date.parse(row.time_tag)))throw new FeedError('INVALID_PAYLOAD','GOES UTC observation timestamp invalid');
   const flux=numeric(row.flux,'corrected solar flux'),observed=numeric(row.observed_flux,'observed solar flux'),satellite=numeric(row.satellite,'GOES satellite');
   if(flux<0||observed<0||!Number.isInteger(satellite)||satellite<=0)throw new FeedError('INVALID_PAYLOAD','GOES flux or satellite identifier invalid');
   return {energy:String(row.energy),flux_w_m2:flux,observed_flux_w_m2:observed,satellite,observed_at:row.time_tag};
  }).sort((a,b)=>Date.parse(a.observed_at)-Date.parse(b.observed_at));
  if(!records.length)throw new FeedError('NO_COVERAGE','No unflagged GOES solar observations in the provider window');
  const channels=[...new Map(records.map(row=>[row.energy,row])).values()];
  return {updated_at:records.at(-1)!.observed_at,data:{channels,record_count:records.length,note:'Latest unflagged observation per band in a rolling six-hour provider file. One-minute averages; channel timestamps can differ. No solar flare event or local impact inferred.'}};
 }
}
export const solar=new SolarConnector();
export class ReportsConnector extends BaseConnector<{ reports:{id:string;title:string;url:string;date:string}[] }> {
 constructor(){super(spec('reliefweb','UN OCHA ReliefWeb','https://reliefweb.int',4,'ocha','Human-curated Pakistan reports. Report time and retrieval time remain separate.','report',1440));}
 protected async load(){const app=secret('RELIEFWEB_APPNAME');if(!app)throw new FeedError('CONFIGURATION_REQUIRED','Approved ReliefWeb application name is not configured');const r=await this.json('https://api.reliefweb.int/v2/reports?appname='+encodeURIComponent(app),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filter:{field:'country.iso3',value:'PAK'},fields:{include:['title','url','date.created']},limit:10,sort:['date.created:desc']})});if(!Array.isArray(r.data))throw new FeedError('INVALID_PAYLOAD','Missing report collection');return {updated_at:r.data[0]?.fields?.date?.created??null,data:{reports:r.data.map((x:any)=>({id:String(x.id),title:String(x.fields.title),url:String(x.fields.url),date:String(x.fields.date.created)}))}};}
}
export const runtimeConfiguration: Record<string,string> = {};
export function configureEnvironment(env: Record<string,unknown>) { for(const key of ['OPENAQ_KEY','RELIEFWEB_APPNAME']) if(typeof env[key]==='string')runtimeConfiguration[key]=env[key] as string; }
function secret(key:string){return runtimeConfiguration[key] ?? (typeof process!=='undefined'?process.env[key]:undefined);}
export function parseCsv(text:string):Record<string,string>[] {
 const rows:string[][]=[]; let row:string[]=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(field);field='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);field='';if(row.some(x=>x.length))rows.push(row);row=[];}else field+=c;}
 if(quoted)throw new FeedError('INVALID_PAYLOAD','Unterminated CSV field');if(field.length||row.length){row.push(field);rows.push(row);}const headers=rows.shift();if(!headers||!headers.includes('latitude')||!headers.includes('longitude'))throw new FeedError('INVALID_PAYLOAD','Thermal-detection CSV headers missing');return rows.map(r=>{if(r.length!==headers.length)throw new FeedError('INVALID_PAYLOAD','CSV row length mismatch');return Object.fromEntries(headers.map((h,i)=>[h,r[i]]));});
}
export class FirmsConnector extends BaseConnector<{detections:{lat:number;lon:number;brightness_k:number;confidence:string;observed_at:string}[];scope:string}> {
 constructor(){super(spec('firms','NASA FIRMS · VIIRS SNPP','https://firms.modaps.eosdis.nasa.gov/api/area/',2,'viirs','Public NASA South Asia VIIRS SNPP file, filtered to the monitoring rectangle. Provider file timestamps can lag; detections are not confirmed wildfire perimeters.','observation',360));}
 protected async load(){const text=await (await this.request('https://firms.modaps.eosdis.nasa.gov/data/active_fire/suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_South_Asia_24h.csv',{headers:{Accept:'text/csv'}})).text();const rows=parseCsv(text);const numberField=(value:string,field:string)=>{if(typeof value!=='string'||!value.trim())throw new FeedError('INVALID_PAYLOAD','Missing '+field);return numeric(Number(value),field);};const parsed=rows.map(r=>{const hhmm=r.acq_time.padStart(4,'0');const observed_at=`${r.acq_date}T${hhmm.slice(0,2)}:${hhmm.slice(2)}:00Z`;if(!Number.isFinite(Date.parse(observed_at)))throw new FeedError('INVALID_PAYLOAD','Invalid satellite observation time');return {lat:numberField(r.latitude,'latitude'),lon:numberField(r.longitude,'longitude'),brightness_k:numberField(r.bright_ti4,'brightness temperature'),confidence:r.confidence,observed_at};});const detections=parsed.filter(d=>d.lat>=23.69&&d.lat<=37.08&&d.lon>=60.87&&d.lon<=77.84);return {updated_at:detections.length?detections.map(d=>d.observed_at).sort().at(-1)!:null,data:{detections,scope:'Rectangular monitoring area, not a Pakistan boundary or fire perimeter'}};}
}
export class EonetConnector extends BaseConnector<{events:{id:string;title:string;categories:string[];sources:{id:string;url:string}[];geometry:unknown[]}[];scope:string}> {
 constructor(){super(spec('eonet','NASA EONET','https://eonet.gsfc.nasa.gov/docs/v3',4,'curated-event-catalog','Curated event metadata intersecting the monitoring rectangle; upstream references can overlap other sources.','report',1440));}
 protected async load(){const raw=await this.json('https://eonet.gsfc.nasa.gov/api/v3/events?bbox=60.5,37.5,78,23.5&status=open&days=30&limit=50');if(!Array.isArray(raw.events))throw new FeedError('INVALID_PAYLOAD','Missing EONET event array');const events=raw.events.map((e:any)=>{if(!Array.isArray(e.geometry)||!Array.isArray(e.sources)||!Array.isArray(e.categories))throw new FeedError('INVALID_PAYLOAD','Incomplete event evidence');return {id:String(e.id),title:String(e.title),categories:e.categories.map((c:any)=>String(c.title)),sources:e.sources.map((r:any)=>({id:String(r.id),url:String(r.url)})),geometry:e.geometry};});return {updated_at:null,data:{events,scope:'Events with points inside a rectangular area; district attribution unavailable'}};}
}
export class OpenAQConnector extends BaseConnector<{stations:{id:number;name:string;provider:string;lat:number;lon:number;measurements:{pm25:number;time:string;sensor_id:number}[]}[];scope:string}> {
 constructor(){super(spec('openaq','OpenAQ Ground Monitors','https://docs.openaq.org/resources/latest',1,'ground-monitor-providers','Latest PM2.5 readings joined to station sensor metadata. Samples up to five fixed Pakistan stations, not nationwide coverage.','observation',90));}
 protected async load(){const key=secret('OPENAQ_KEY');if(!key)throw new FeedError('CONFIGURATION_REQUIRED','OpenAQ API key is not configured');const headers={'X-API-Key':key};const raw=await this.json('https://api.openaq.org/v3/locations?bbox=60.5,23.5,78,37.5&parameters_id=2&limit=100',{headers});if(!Array.isArray(raw.results))throw new FeedError('INVALID_PAYLOAD','Missing OpenAQ locations');const locations=raw.results.filter((l:any)=>l.country?.code==='PK'&&l.isMobile===false).slice(0,5);if(!locations.length)throw new FeedError('NO_COVERAGE','No fixed Pakistan PM2.5 stations were returned');const stations=await Promise.all(locations.map(async(l:any)=>{const id=numeric(l.id,'station id');const sensors=l.sensors?.filter((s:any)=>s.parameter?.id===2);if(!Array.isArray(sensors))throw new FeedError('INVALID_PAYLOAD','Missing station sensor metadata');if(sensors.some((s:any)=>!['µg/m³','μg/m³'].includes(s.parameter.units)))throw new FeedError('INVALID_UNITS','PM2.5 station units do not match');const latest=await this.json(`https://api.openaq.org/v3/locations/${id}/latest`,{headers});if(!Array.isArray(latest.results))throw new FeedError('INVALID_PAYLOAD','Missing station readings');const measurements=latest.results.filter((r:any)=>sensors.some((s:any)=>s.id===r.sensorsId)).map((r:any)=>{const time=r.datetime?.utc;if(typeof time!=='string'||!Number.isFinite(Date.parse(time)))throw new FeedError('INVALID_PAYLOAD','Invalid ground observation timestamp');return {pm25:numeric(r.value,'ground PM2.5'),time,sensor_id:numeric(r.sensorsId,'sensor id')};});return {id,name:String(l.name),provider:String(l.provider?.name??'Unspecified'),lat:numeric(l.coordinates?.latitude,'latitude'),lon:numeric(l.coordinates?.longitude,'longitude'),measurements};}));const times=stations.flatMap(s=>s.measurements.map(m=>m.time));if(!times.length)throw new FeedError('NO_COVERAGE','Stations returned no matching PM2.5 readings');return {updated_at:times.sort().at(-1)!,data:{stations,scope:'First five fixed Pakistan stations returned by provider; readings may be stale. No city-wide interpolation or AQI conversion.'}};}
}
export const firms=new FirmsConnector(),eonet=new EonetConnector(),openaq=new OpenAQConnector();
export class PowerConnector extends BaseConnector<{days:{date:string;solar:number|null;humidity:number|null;temperature:number|null}[];units:Record<string,string>;window:{start:string;end:string};note:string}> {
 constructor(){super(spec('power','NASA POWER Daily Archive','https://power.larc.nasa.gov/docs/services/api/temporal/daily/',3,'nasa-power','Daily gridded solar and meteorological archive, UTC, seven-day window ending seven days before retrieval. Not a climate baseline or ground observation.','observation',14400));}
 protected async load(a:Record<string,unknown>){
  const point=coords(a);const day=(offset:number)=>new Date(Date.now()-offset*86400000).toISOString().slice(0,10).replaceAll('-','');const start=day(13),end=day(7);
  const r=await this.json(`https://power.larc.nasa.gov/api/temporal/daily/point?${point}&parameters=ALLSKY_SFC_SW_DWN,RH2M,T2M&community=RE&start=${start}&end=${end}&format=JSON&time-standard=UTC`);
  const params=r.properties?.parameter,fill=numeric(r.header?.fill_value,'archive fill value');
  if(!params||!r.parameters)throw new FeedError('INVALID_PAYLOAD','Missing NASA POWER parameter metadata');
  const keys=['ALLSKY_SFC_SW_DWN','RH2M','T2M'];const units:Record<string,string>={};
  for(const key of keys){if(!params[key]||typeof params[key]!=='object'||typeof r.parameters[key]?.units!=='string')throw new FeedError('INVALID_PAYLOAD','Missing archive values or units');units[key]=r.parameters[key].units;}
  const dates=[...new Set(keys.flatMap(key=>Object.keys(params[key])))].sort();
  const value=(key:string,date:string)=>{const n=params[key][date];if(n===undefined||n===fill)return null;return numeric(n,key);};
  const days=dates.map(date=>{if(!/^\d{8}$/.test(date)||date<start||date>end)throw new FeedError('INVALID_PAYLOAD','Invalid archive day');return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),solar:value(keys[0],date),humidity:value(keys[1],date),temperature:value(keys[2],date)};});
  if(!days.some(d=>d.solar!==null||d.humidity!==null||d.temperature!==null))throw new FeedError('NO_COVERAGE','Archive returned only missing values');
  return {updated_at:null,data:{days,units,window:{start,end},note:'Daily archive; missing cells remain null. Date is a data day, not publication time. No historical anomaly is inferred.'}};
 }
}
export const power=new PowerConnector();
export class UnavailableConnector extends BaseConnector<never> {
 constructor(id:string,name:string,url:string,tier:1|2|3|4,private reason:string){super(spec(id,name,url,tier,id,'Unavailable integration; no data substituted.'));}
 protected async load():Promise<never>{throw new FeedError('INTEGRATION_UNAVAILABLE',this.reason);}
}
export const weather=new WeatherConnector(), flood=new FloodConnector(), air=new AirConnector(), elevation=new ElevationConnector(), quakes=new QuakeConnector(), radar=new RadarConnector(), space=new SpaceConnector(), reports=new ReportsConnector();
export const unavailable:UnavailableConnector[] = [];
export const connectors=[airportWeather,riverRegistry,riverStation,weather,detailedForecast,outlook,flood,air,elevation,quakes,radar,space,solar,reports,firms,eonet,openaq,power,gdacs,ndma,chirps,dailyArchive,population,infrastructure,...unavailable];

