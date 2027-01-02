import test from 'node:test';
import assert from 'node:assert/strict';
import {compareForecasts} from '../lib/climate/compare.ts';
import {comparisonCSV} from '../web/compare.js';
import {domainLatest,NasaImageryConnector} from '../lib/climate/connectors/imagery.ts';
const params=(s:string)=>new URLSearchParams({places:s});
const start=new Date().toISOString().slice(0,13)+':00:00.000Z';
const source={id:'test',retrieved_at:start};
const good={ok:true,source,data:{window_start:start,windows:[{start,precipitation_mm:0,max_temperature_c:null}]}};
test('reject unknown, repeated, missing and excessive locations before any provider call',async()=>{
 let calls=0;
 const provider={execute:()=>{calls++;return good;}} as any;
 for(const p of ['','lahore','lahore,unknown','lahore,lahore','lahore,karachi,islamabad,quetta,multan'])
  await assert.rejects(compareForecasts(params(p),provider));
 await assert.rejects(compareForecasts(new URLSearchParams('places=lahore,karachi&places=multan,quetta'),provider));
 assert.equal(calls,0);
});
test('keep order, nulls and zero when a place fails or the forecast hour changes',async()=>{
 const queue=[good,{ok:false,source,error:{code:'TIMEOUT'}},{...good,data:{...good.data,window_start:'2000-01-01T00:00:00.000Z'}}];
 const report=await compareForecasts(params('lahore,multan,karachi'),{execute:async()=>queue.shift()} as any);
 assert.equal(report.available,1);
 assert.deepEqual(report.rows.map(r=>r.location.slug),['lahore','multan','karachi']);
 assert.equal(report.rows[1].windows,null);
 assert.equal(report.rows[2].error?.code,'WINDOW_CHANGED');
 const csv=comparisonCSV(report);
 assert.match(csv,/,0,,,,,,test,/);
 assert.match(csv,/TIMEOUT/);
 assert.match(csv,/WINDOW_CHANGED/);
});
test('a missing flood domain preserves true colour imagery and labels historical dates',async()=>{
 const provider=new NasaImageryConnector();
 (provider as any).request=async(url:string)=>new Response(url.includes('VIIRS')?'<Domain>2024-01-01</Domain>':'<empty/>');
 const r=await provider.execute();
 assert.ok(r.ok);
 assert.deepEqual(r.data.layers.map(l=>l.key),['truecolor']);
 assert.equal(r.data.layers[0].historical,true);
 assert.throws(()=>domainLatest('<Domain>2024-02-31</Domain>'));
});
