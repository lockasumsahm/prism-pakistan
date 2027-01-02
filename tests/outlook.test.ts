import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOutlook,outlookModels} from '../lib/climate/connectors/outlook.ts';
import {spread,wettestPeriod,forecastBrief} from '../web/newsroom.js';
const now=Date.parse('2027-01-02T09:30:00Z');
function fixture(){
 const hourly:Record<string,any>={time:Array.from({length:120},(_,i)=>Date.parse('2027-01-02T00:00Z')/1000+i*3600)};
 const hourly_units:Record<string,string>={};
 for(const m of outlookModels){
   for(const [key,unit,value] of [['precipitation','mm',0],['temperature_2m','°C',-3],['wind_speed_10m','km/h',13]] as const){
     const name=key+'_'+m.id;
     hourly_units[name]=unit;hourly[name]=Array(120).fill(value);
   }
 }
 return {hourly,hourly_units};
}
test('outlook uses full future windows, preserving zero and sub-zero temperatures',()=>{
 const raw=fixture();
 raw.hourly.precipitation_icon_global[10]=100;
 raw.hourly.precipitation_icon_global[11]=2;
 raw.hourly.precipitation_icon_global[16]=3;
 raw.hourly.precipitation_icon_global[17]=6;
 const d=parseOutlook(raw,now);
 assert.equal(d.window_start,'2027-01-02T10:00:00.000Z');
 assert.equal(d.window_end,'2027-01-05T10:00:00.000Z');
 const m=d.models[2];assert.equal(m.six_hour.length,12);
 assert.deepEqual(m.six_hour.slice(0,3).map(w=>w.precipitation_mm),[5,6,0]);
 assert.equal(m.daily[0].precipitation_mm,11);
 assert.equal(m.daily[0].high_c,-3);
 assert.match(wettestPeriod(m,String),/^6 mm · 2027-01-02T16/);
});
test('missing cells and incompatible units only affect the matching metric and model',()=>{
 const raw=fixture();
 raw.hourly.precipitation_ecmwf_ifs025[12]=null;
 raw.hourly_units.wind_speed_10m_gfs_seamless='mph';
 raw.hourly.temperature_2m_icon_global[36]=300;
 const d=parseOutlook(raw,now);
 assert.equal(d.models[0].daily[0].precipitation_mm,null);
 assert.equal(d.models[0].daily[1].precipitation_mm,0);
 assert.equal(d.models[1].daily[0].wind_max_kmh,null);
 assert.equal(d.models[2].daily[1].high_c,null);
 assert.equal(wettestPeriod(d.models[0],String),'Incomplete first day');
 assert.deepEqual(spread([null,0,3]),{text:'0 to 3',count:2});
 assert.deepEqual(spread([null,null]),{text:'—',count:0});
});
test('duplicate time, old series and no model values fail closed',()=>{
 const raw=fixture();raw.hourly.time[1]=raw.hourly.time[0];
 assert.throws(()=>parseOutlook(raw,now));
 assert.throws(()=>parseOutlook(fixture(),now+120*3600000));
 assert.throws(()=>parseOutlook({...fixture(),hourly_units:{}},now));
});
test('brief carries place, source, full window and denominator including failed model',()=>{
 const raw=fixture();delete raw.hourly.precipitation_icon_global;
 const brief=forecastBrief({data:parseOutlook(raw,now),location:{slug:'lahore',name:'Lahore',province:'Punjab',lat:31,lon:74},source:{retrieved_at:'2027-01-02T09:30:00Z'}},String);
 for(const fragment of ['Lahore','2027-01-03T10:00','2/3 models','Open-Meteo','NOAA GFS','No flood','location=lahore'])assert.ok(brief.includes(fragment));
});
test('100 simultaneous requests for the same place share one provider read in an instance',async()=>{
 const {OutlookConnector}=await import('../lib/climate/connectors/outlook.ts');
 const provider=new OutlookConnector();
 let reads=0;
 const raw=fixture();
 raw.hourly.time=raw.hourly.time.map((_:number,i:number)=>Math.floor(Date.now()/3600000)*3600+i*3600);
 (provider as any).json=async()=>{reads++;return raw;};
 const results=await Promise.all(Array.from({length:100},()=>provider.execute({slug:'lahore'})));
 assert.ok(results.every(r=>r.ok));
 assert.equal(reads,1);
 assert.equal((await provider.execute({slug:'lahore'})).cached,true);
});
