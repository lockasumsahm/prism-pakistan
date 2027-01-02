import {BaseConnector,FeedError} from './base.ts';
import {locationFor} from '../locations.ts';

export const outlookModels=[
 {id:'ecmwf_ifs025',name:'ECMWF IFS',url:'https://open-meteo.com/en/docs/ecmwf-api'},
 {id:'gfs_seamless',name:'NOAA GFS',url:'https://open-meteo.com/en/docs/gfs-api'},
 {id:'icon_global',name:'DWD ICON',url:'https://open-meteo.com/en/docs/dwd-api'}
];
const outlookFields=['precipitation','temperature_2m','wind_speed_10m'];
const outlookUnits=['mm','°C','km/h'];
const hourMs=3600000;

export function parseOutlook(raw:any,now=Date.now()){
 const times=raw?.hourly?.time;
 if(!Array.isArray(times)||times.length>144||!times.length||
    times.some((t,i)=>!Number.isSafeInteger(t)||t%3600!==0||(i&&t-times[i-1]!==3600)))
   throw new FeedError('INVALID_PAYLOAD','Invalid hourly time axis');
 // Start at the next full UTC hour. Accumulations are labelled at interval end.
 const start=(Math.floor(now/hourMs)+1)*hourMs;
 const index=times.indexOf(start/1000+3600);
 if(index<0||index+72>times.length)throw new FeedError('NO_COVERAGE','Missing full outlook period');
 const iso=(i:number)=>new Date(start+i*hourMs).toISOString();
 const models=outlookModels.map(model=>{
   const keys=outlookFields.map(field=>field+'_'+model.id);
   const arrays=keys.map((key,k)=>{
     const values=raw.hourly[key];
     if(raw.hourly_units?.[key]!==outlookUnits[k]||!Array.isArray(values)||values.length!==times.length)return null;
     return values.slice(index,index+72).map((v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&
       (k===1?v>=-100&&v<=70:v>=0&&v<=(k===0?2000:600))?v:null);
   });
   function aggregate(k:number,offset:number,count:number,op:'sum'|'max'|'min'){
     const a=arrays[k]?.slice(offset,offset+count);
     if(!a||a.some((x:number|null)=>x===null))return null;
     const value=op==='sum'?a.reduce((s:number,n:number)=>s+n,0):op==='max'?Math.max(...a):Math.min(...a);
     // Keep precipitation precision for peak selection. Remove binary addition noise.
     return op==='sum'?Number(value.toFixed(6)):Math.round(value*10)/10;
   }
   function windows(count:number){
     return Array.from({length:72/count},(_,i)=>{
       const offset=i*count;
       return {start:iso(offset),end:iso(offset+count),precipitation_mm:aggregate(0,offset,count,'sum'),
         high_c:aggregate(1,offset,count,'max'),low_c:aggregate(1,offset,count,'min'),wind_max_kmh:aggregate(2,offset,count,'max')};
     });
   }
   const six_hour=windows(6),daily=windows(24);
   const complete_hours=arrays.map(a=>a?.filter(Number.isFinite).length??0);
   return {...model,complete_hours:Object.fromEntries(outlookFields.map((f,i)=>[f,complete_hours[i]])),six_hour,daily};
 });
 if(!models.some(m=>m.six_hour.some(w=>w.precipitation_mm!==null||w.high_c!==null||w.wind_max_kmh!==null)))
   throw new FeedError('NO_COVERAGE','No complete six-hour model windows');
 const timing=Array.from({length:3},(_,d)=>{
   const totals=models.map(m=>m.daily[d].precipitation_mm);
   const complete=totals.filter(Number.isFinite).length;
   const peaks=models.map(m=>{
     const a=m.six_hour.slice(4*d,4*d+4).map(w=>w.precipitation_mm);
     if(a.some(v=>v===null))return null;
     const peak=Math.max(...a as number[]);
     return peak===0?[]:a.flatMap((v,i)=>v===peak?[i]:[]);
   });
   const peak_overlap=complete===models.length&&peaks.every(p=>p?.length)
     ?[0,1,2,3].filter(i=>peaks.every(p=>p!.includes(i))):null;
   return {start:models[0].daily[d].start,end:models[0].daily[d].end,complete_models:complete,
     peak_indices:peaks,common_peak_indices:peak_overlap,
     status:complete<models.length?'INCOMPLETE':peak_overlap===null?'AT_LEAST_ONE_ZERO':peak_overlap.length?'SHARED_PEAK':'DIFFERENT_PEAKS'};
 });
 return {timing,window_start:iso(0),window_end:iso(72),models,
   note:'Grid point guidance from a shared distributor. Precipitation includes snow water equivalent. Temperature and wind use hourly samples ending each interval. Missing values remain null. Model spread is not a probability or an official warning.'};
}

export class OutlookConnector extends BaseConnector<ReturnType<typeof parseOutlook>>{
 constructor(){super({id:'model-outlook',name:'ECMWF IFS, NOAA GFS and DWD ICON via Open-Meteo',
  url:'https://open-meteo.com/en/docs',endpoint:'https://api.open-meteo.com/v1/forecast',
  tier:3,family:'numerical-weather-models',temporal_kind:'forecast',stale_after_minutes:60,
  license:'Open-Meteo CC BY 4.0, free service for non-commercial use. Derived aggregates by PRISM.',
  methodology:'Separate single-model 6-hour and 24-hour windows at the same registered point. No weighting, voting, station verification or hazard calibration.'},
  {ttl:900000,timeout:6500,retries:0,threshold:5,cooldown:60000});}
 protected async load(a:Record<string,unknown>){
   const loc=locationFor(String(a.slug));
   if(!loc)throw new FeedError('INVALID_LOCATION','Unknown reference point');
   const params=new URLSearchParams({latitude:String(loc.lat),longitude:String(loc.lon),models:outlookModels.map(m=>m.id).join(','),
     hourly:outlookFields.join(','),forecast_days:'5',timezone:'UTC',timeformat:'unixtime',wind_speed_unit:'kmh',precipitation_unit:'mm',temperature_unit:'celsius'});
   const raw=await this.json(this.spec.endpoint+'?'+params);
   return {updated_at:null,data:parseOutlook(raw)};
 }
}
export const outlook=new OutlookConnector();
