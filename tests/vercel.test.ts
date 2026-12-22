import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
execFileSync(process.execPath,['scripts/build-vercel.mjs']);
const {default:handler}=await import('../.vercel-upload/api/prism.mjs');
async function invoke(url:string,method='GET',body?:unknown){const chunks:Buffer[]=[];const headers:Record<string,string>={};const res={statusCode:200,setHeader(key:string,value:string){headers[key]=value;},write(chunk:Uint8Array){chunks.push(Buffer.from(chunk));},end(){}};await handler({url,method,headers:{'x-forwarded-for':'192.0.2.1'},body},res);return {status:res.statusCode,headers,text:Buffer.concat(chunks).toString()};}
test('Vercel rewrite adapter returns the sourced district registry and preserved city references',async()=>{const r=await invoke('/api/prism?prism_path=/api/public/v1/locations');assert.equal(r.status,200);assert.equal(JSON.parse(r.text).locations.length,162);assert.equal(r.headers['x-content-type-options'],'nosniff');});
test('Vercel adapter handles parsed JSON POST bodies for MCP',async()=>{const r=await invoke('/api/prism?prism_path=/mcp','POST',{jsonrpc:'2.0',id:7,method:'tools/list'});assert.equal(r.status,200);assert.equal(JSON.parse(r.text).result.tools.length,16);});
test('Vercel returns JSON-RPC invalid request errors for non-object payloads and invalid IDs', async () => {
  for (const body of [null, [], true, {jsonrpc: '2.0', id: [], method: 'ping'}]) {
    const result = await invoke('/api/prism?prism_path=/mcp', 'POST', body);
    assert.equal(result.status, 400);
    assert.deepEqual(JSON.parse(result.text), {
      jsonrpc: '2.0',
      id: null,
      error: {code: -32600, message: 'Invalid JSON-RPC request'},
    });
  }
});
test('Vercel sitemap returns headers without a body for HEAD and rejects POST', async () => {
  const path = '/api/prism?prism_path=/sitemap.xml';
  const head = await invoke(path, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers['content-type'], 'application/xml; charset=utf-8');
  assert.equal(head.text, '');
  assert.equal((await invoke(path, 'POST', {})).status, 405);
});
test('Vercel adapter preserves query arguments and rejects unknown locations',async()=>{const r=await invoke('/api/prism?prism_path=/api/public/v1/briefings&location=missing&kind=family');assert.equal(r.status,400);assert.equal(JSON.parse(r.text).error,'INVALID_REQUEST');});
test('Vercel page rewrites retain server-rendered metadata and geolocation policy',async()=>{const r=await invoke('/api/prism?prism_path=/officer');assert.equal(r.status,200);assert.match(r.text,/<title>Evidence Officer · PRISM<\/title>/);assert.match(r.text,/rel="canonical" href="https:\/\/prism-pakistan.vercel.app\/officer"/);assert.equal(r.headers['permissions-policy'],'camera=(), microphone=(), geolocation=(self)');});
