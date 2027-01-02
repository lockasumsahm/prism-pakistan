import { population, infrastructure } from './connectors/spatial.ts';
import { gdacs, chirps } from './connectors/extended.ts';
import { nasaImagery } from './connectors/imagery.ts';
import { locations, referenceLocations, locationFor } from './locations.ts';
import { weather, flood, air, elevation, quakes, radar, space, solar, reports, connectors, unavailable,firms,eonet,openaq,power } from './connectors/feeds.ts';
export async function snapshot(slug: string) { const location=locationFor(slug); if(!location)throw new Error('Unknown monitoring location');return pointSnapshot(location); }
export async function pointSnapshot(location: {slug:string;name:string;province:string;lat:number;lon:number;profile:string}) { const args={lat:location.lat,lon:location.lon};const [w,f,a,e]=await Promise.all([weather.execute(args),flood.execute(args),air.execute(args),elevation.execute(args)]);return {location,weather:w,flood:f,air:a,elevation:e,risk:{level:'UNASSESSED',score:null,reason:'Calibrated local thresholds, slope and independent hazard evidence are not available. Missing inputs are never replaced with zero.'},generated_at:new Date().toISOString()}; }
// Promise sharing only. Each connector retains its own freshness and failure policy.
export function singleFlight<T>(run:()=>Promise<T>){
 let pending:Promise<T>|undefined;
 return ()=>pending??=(Promise.resolve().then(run).finally(()=>{pending=undefined;}));
}
export const overview=singleFlight(loadOverview);
async function loadOverview(){ const rows=[]; // bounded concurrency protects provider budgets
 for(let i=0;i<referenceLocations.length;i+=4)rows.push(...await Promise.all(referenceLocations.slice(i,i+4).map(l=>pointSnapshot(l))));
 return { locations:rows,scope:'12 reference locations; not complete administrative district coverage',generated_at:new Date().toISOString(),warning:'Forecast models are not ground observations. PRISM does not issue official evacuation alerts.' }; }
export const sourceLedger=singleFlight(loadLedger);
async function loadLedger(){return Promise.all([...connectors,nasaImagery].map(async c=>{const envelope=await c.execute(c.spec.id==='model-outlook'?{slug:'karachi'}:['airport-weather','open-meteo-weather','open-meteo-detail','open-meteo-flood','open-meteo-air','elevation','power','chirps','worldpop','osm'].includes(c.spec.id)?{lat:24.8607,lon:67.0011}:c.spec.id==='pmd-river-station'?{id:74}:{});return {health:c.health(),envelope};}));}
export async function briefing(kind='national',slug='karachi'){
 if(!['national','regional','family','agriculture','officer'].includes(kind))throw new Error('Invalid briefing kind');
 const s=await snapshot(slug);
 let scope=s.location.name; let track='Reference-location operational context.';
 if(kind==='national'||kind==='regional'){
   const national=await overview();const rows=kind==='regional'?national.locations.filter(row=>row.location.province===s.location.province):national.locations;
   const available=rows.filter(row=>row.weather.ok);const values=available.map(row=>row.weather.ok?row.weather.data.rain_next_24h_mm:0);
   scope=kind==='regional'?s.location.province+' reference locations':'Pakistan reference locations';
   track=`${available.length}/${rows.length} reference-location weather forecasts available. ${values.length?'Highest next-24-hour forecast rainfall among these points: '+Math.max(...values).toFixed(1)+' mm.':'Rainfall comparison unavailable.'} No count of warning or critical districts is produced because risk is unassessed.`;
 } else if(kind==='family'){
   track=s.air.ok?`Modelled PM2.5 ${s.air.data.pm25.toFixed(1)} µg/m³; US AQI ${s.air.data.us_aqi.toFixed(0)}. Road waterlogging, visibility and route safety are not assessed.`:`Air-quality feed offline: ${s.air.error.code}. Road waterlogging and route safety are not assessed.`;
 } else if(kind==='agriculture'){
   track=s.weather.ok?`Modelled topsoil moisture (0–7 cm): ${s.weather.data.soil_moisture.toFixed(3)} m³/m³. Crop stress or irrigation requirements cannot be established from a universal moisture threshold; soil type and crop context are missing.`:`Agricultural weather context unavailable: ${s.weather.error.code}. No irrigation or harvesting advice is generated.`;
 }
 const sections=[{title:'Executive Answer',text:`${scope}: hazard status remains unassessed. ${track}`},{title:'Current Situation',text:s.weather.ok?`Model forecast valid ${s.weather.source.updated_at}: temperature ${s.weather.data.temp_c.toFixed(1)} °C, next 24-hour rainfall ${s.weather.data.rain_next_24h_mm.toFixed(1)} mm.`:`Data unavailable: ${s.weather.error.code} — ${s.weather.error.message}`},{title:'What May Happen Next',text:s.weather.ok?`Modelled seven-day cumulative rainfall: ${s.weather.data.rain_next_7d_mm.toFixed(1)} mm. This is a forecast, not an observed rainfall total.`:'Outlook unavailable because the weather connector has no usable data.'},{title:'Why It Matters',text:'Population exposure, road disruption and infrastructure impacts cannot be quantified without validated geospatial evidence.'},{title:'Confidence & Evidence',text:`INSUFFICIENT for critical alerts. ${[s.weather,s.flood,s.air,s.elevation].filter(e=>e.ok).length}/4 connectors returned data. Connector availability is not independent hazard consensus.`},{title:'Recommended Operational Actions',text:'Check official PMD and NDMA advisories before decisions. Do not treat an unavailable or unassessed status as safe. Avoid entering floodwater when an official warning is issued.'},{title:'Verifiable Sources',text:[s.weather,s.flood,s.air,s.elevation].map(e=>`${e.source.name}: ${e.ok?'retrieved '+e.source.retrieved_at:e.error.code}`).join(' · ')}];return {kind,scope,location:s.location,sections,evidence:[s.weather,s.flood,s.air,s.elevation],missing_data:[s.weather,s.flood,s.air,s.elevation].filter(e=>!e.ok).map(e=>({source:e.source.name,code:e.error!.code,reason:e.error!.message})),coverage:{available:[s.weather,s.flood,s.air,s.elevation].filter(e=>e.ok).length,total:4,meaning:'Connector availability, not hazard confidence'},generated_at:s.generated_at,mode:'deterministic-evidence-brief'};}
export { locations, quakes,radar,space,solar,reports,connectors,unavailable,firms,eonet,openaq,power };

export async function coordinateSnapshot(lat:number,lon:number){
 const location={slug:`point-${lat.toFixed(4)}-${lon.toFixed(4)}`,name:`${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E`,province:"Selected map coordinate",profile:"Local hazard calibration unavailable",lat,lon};
 const args={lat,lon};const [w,f,a,e]=await Promise.all([weather.execute(args),flood.execute(args),air.execute(args),elevation.execute(args)]);return {location,weather:w,flood:f,air:a,elevation:e,risk:{level:"UNASSESSED",score:null,reason:"No calibrated local hazard thresholds. Model output is not a ground warning."},generated_at:new Date().toISOString()};
}

export async function communityContext(slug:string){const l=locationFor(slug);if(!l)throw new Error('Unknown monitoring location');const args={lat:l.lat,lon:l.lon};const [p,i]=await Promise.all([population.execute(args),infrastructure.execute(args)]);return {location:l,population:p,infrastructure:i,generated_at:new Date().toISOString(),note:'Both sources use a 0.01-degree query square. These are geographic context, not exposed people, safe routes or facility availability.'};}

