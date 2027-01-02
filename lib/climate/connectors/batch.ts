import {BaseConnector,FeedError} from './base.ts';
import {outlookModels,parseOutlook,outlook} from './outlook.ts';
import {districts} from '../districts.ts';

type DistrictPoint={lat:number;lon:number};
const batchSpec={...outlook.spec,id:'district-precipitation',name:'PRISM precipitation windows via Open-Meteo',
 methodology:'Hourly precipitation in mm, including snow water equivalent. Model-specific totals require complete hourly coverage. No observed rainfall, probabilities or official warnings.'};
const batchPolicy={ttl:1800000,timeout:10500,retries:0,threshold:4,cooldown:60000};
export function batchURL(places:DistrictPoint[]){
 const params=new URLSearchParams({latitude:places.map(l=>l.lat).join(','),longitude:places.map(l=>l.lon).join(','),
   models:outlookModels.map(m=>m.id).join(','),hourly:'precipitation',forecast_days:'5',timezone:'UTC',timeformat:'unixtime',precipitation_unit:'mm'});
 return batchSpec.endpoint+'?'+params;
}

export function districtRecord(raw:any,place:DistrictPoint,now:number){
 const lat=raw?.latitude,lon=raw?.longitude;
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180||
    Math.abs(lat-place.lat)>0.6||Math.min(Math.abs(lon-place.lon),360-Math.abs(lon-place.lon))>0.6||raw.utc_offset_seconds!==0)
   throw new FeedError('GRID_MISMATCH','Forecast grid or timezone mismatch');
 const parsed=parseOutlook(raw,now);
 const idx=raw.hourly.time.indexOf(Date.parse(parsed.window_start)/1000+3600);
 const models=parsed.models.map(m=>{
   const k='precipitation_'+m.id;
   const series=raw.hourly[k];
   const hourly_mm=Array.isArray(series)&&series.length===raw.hourly.time.length&&raw.hourly_units?.[k]==='mm'
     ?series.slice(idx,idx+72).map((v:any)=>Number.isFinite(v)&&v>=0&&v<=2000?v:null):Array(72).fill(null);
   return {id:m.id,hourly_mm,six_hour_mm:m.six_hour.map(w=>w.precipitation_mm),daily_mm:m.daily.map(w=>w.precipitation_mm)};
 });
 const days=parsed.timing;
 return {point:place,grid:{lat,lon},window_start:parsed.window_start,models,days};
}

export function parseDistrictBatch(raw:any,places:typeof districts[number][],now=Date.now()){
 if(!Array.isArray(raw)||raw.length!==places.length)throw new FeedError('INVALID_PAYLOAD','Unexpected point count');
 return places.map((p,i)=>{
   const r=raw[i];
   if(r?.location_id!=null&&r.location_id!==i)throw new FeedError('GRID_MISMATCH','Unexpected point order');
   return {slug:p.slug,name:p.name,province:p.province,pcode:p.pcode,...districtRecord(r,{lat:p.lat,lon:p.lon},now)};
 });
}

export class DistrictBatchConnector extends BaseConnector<ReturnType<typeof parseDistrictBatch>>{
 constructor(){super(batchSpec,batchPolicy);}
 protected async load(a:Record<string,unknown>){
   const i=a.batch;
   if(typeof i!=='number'||!Number.isInteger(i)||i<0||i>=Math.ceil(districts.length/10))throw new FeedError('INVALID_BATCH','Unknown district group');
   const places=districts.slice(i*10,i*10+10);
   return {updated_at:null,data:parseDistrictBatch(await this.json(batchURL(places)),places)};
 }
}
export const districtBatch=new DistrictBatchConnector();
