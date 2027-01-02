import test from 'node:test';
import assert from 'node:assert/strict';
import {OriginPool} from '../lib/climate/connectors/base.ts';
import {singleFlight} from '../lib/climate/service.ts';
import {districts} from '../lib/climate/districts.ts';
import {outlookModels} from '../lib/climate/connectors/outlook.ts';
import {parseDistrictBatch} from '../lib/climate/connectors/batch.ts';

const now=Date.parse('2027-01-02T09:24:00Z');
function modelInput(){
 const hourly:any={time:Array.from({length:120},(_,i)=>Date.UTC(2027,0,2)/1000+i*3600)};
 const hourly_units:any={};
 for(const m of outlookModels){
   const k='precipitation_'+m.id;
   hourly_units[k]='mm'; hourly[k]=Array(120).fill(0);
   hourly[k][11+18]=2.27;
 }
 hourly.precipitation_ecmwf_ifs025[11+12]=2.33;
 return {latitude:districts[0].lat,longitude:districts[0].lon,utc_offset_seconds:0,hourly,hourly_units};
}
test('compare before display rounding and distinguish zero and missing',()=>{
 const raw=modelInput();
 raw.hourly.precipitation_icon_global[11+24]=null;
 const [r]=parseDistrictBatch([raw],[districts[0]],now);
 assert.deepEqual(r.days.map(d=>d.status),['DIFFERENT_PEAKS','INCOMPLETE','AT_LEAST_ONE_ZERO']);
 assert.deepEqual(r.days[0].peak_indices,[[2],[3],[3]]);
 assert.equal(r.models[2].daily_mm[1],null);
});
test('reject reordered or spatially unrelated grids and short responses',()=>{
 const raw=modelInput();
 for(const r of [[],[{...raw,location_id:1}],[{...raw,longitude:0}],[{...raw,utc_offset_seconds:3600}]])
   assert.throws(()=>parseDistrictBatch(r,[districts[0]],now));
});
test('tied maxima are preserved when selecting a common time',()=>{
 const raw=modelInput();raw.hourly.precipitation_ecmwf_ifs025[11+18]=2.33;
 const [r]=parseDistrictBatch([raw],[districts[0]],now);
 assert.deepEqual(r.days[0].peak_indices,[[2,3],[3],[3]]);
 assert.deepEqual(r.days[0].common_peak_indices,[3]);
});
test('bounded queue rejects overload, hands off slots, recovers after timeout',async()=>{
 const p=new OriginPool(1,1,25);
 await p.acquire();const second=p.acquire();
 await assert.rejects(p.acquire(),/queue full/);p.release();await second;
 await assert.rejects(p.acquire(),/timed out/);p.release();await p.acquire();p.release();
});
test('national requests share work and recover after a failed request',async()=>{
 let n=0;const run=singleFlight(async()=>{if(!n++)throw Error('temporary');return n;});
 await assert.rejects(run(),/temporary/);
 assert.deepEqual(await Promise.all(Array.from({length:1000},()=>run())),Array(1000).fill(2));
 assert.equal(await run(),3);
});
