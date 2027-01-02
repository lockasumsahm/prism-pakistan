import { locationFor } from './locations.ts';
import { detailedForecast } from './connectors/forecast.ts';

// Each row uses the same validated hourly contract as the forecast page.
export async function compareForecasts(query:URLSearchParams, provider=detailedForecast) {
 const slugs=query.get('places')?.split(',')??[];
 if(query.getAll('places').length!==1||slugs.length<2||slugs.length>4||new Set(slugs).size!==slugs.length)
   throw new Error('Choose two to four different places');
 const places=slugs.map(slug=>{
   const place=locationFor(slug);
   if(!place)throw new Error('Unknown place');
   return place;
 });
 const results=await Promise.all(places.map(({lat,lon})=>provider.execute({lat,lon})));
 const generated_at=new Date().toISOString();
 const start=generated_at.slice(0,13)+':00:00.000Z';
 const rows=results.map((result,i)=>{
   const aligned=result.ok && result.data.window_start===start;
   return {location:places[i],source:result.source,trace_id:result.trace_id,cached:result.cached,
     windows:aligned?result.data.windows:null,
     error:!result.ok?result.error:aligned?null:{code:'WINDOW_CHANGED',message:'Forecast hour changed. Refresh to align windows.'}};
 });
 return {generated_at,window_start:start,available:rows.filter(r=>r.windows).length,rows,
   scope:'Rolling 24-hour point forecasts. Missing values indicate incomplete coverage. No district averages or hazard ratings.'};
}
