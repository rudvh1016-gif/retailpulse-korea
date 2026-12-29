import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAudit } from '../scripts/audit-dependencies.mjs';

function report(high = 0, moderate = 0) {
  return { status: high ? 1 : 0, stdout: JSON.stringify({ vulnerabilities: {},
    metadata: { vulnerabilities: { info: 0, low: 0, moderate, high, critical: 0, total: high + moderate } } }) };
}

test('complete audit passes clean/moderate trees and blocks high findings', () => {
  assert.equal(evaluateAudit(report()).status, 0);
  assert.equal(evaluateAudit(report(0, 1)).status, 0);
  assert.equal(evaluateAudit(report(1)).status, 1);
});

test('fixed esbuild and satori findings block a regression even at moderate severity',()=>{
  for(const id of ['GHSA-67mh-4wv8-2f99','GHSA-wx4j-mvgx-mqwp']){
    const result=report(0,1);
    const data=JSON.parse(result.stdout);
    data.vulnerabilities={nested:{via:['transitive',{url:'https://github.com/advisories/'+id}]}};
    const verdict=evaluateAudit({...result,stdout:JSON.stringify(data)});
    assert.equal(verdict.status,1);
    assert.ok(verdict.message.includes(id));
  }
});

test('the image renderer used by vinext can still return a PNG',async()=>{
  const {createRequire}=await import('node:module');
  const requireFromVinext=createRequire(import.meta.resolve('vinext'));
  assert.ok(requireFromVinext.resolve('@vercel/og/package.json'));
  const {ImageResponse}=await import('@vercel/og');
  const response=new ImageResponse({type:'div',props:{children:'KORETAIL'}},{width:160,height:80});
  assert.equal(response.headers.get('content-type'),'image/png');
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer(),0,8)],[137,80,78,71,13,10,26,10]);
});

test('outages, malformed reports, missing counts and process failures block release', () => {
  for (const result of [
    { status: 1, stdout: '{"error":{"code":"E503"}}' },
    { status: 0, stdout: 'not json' },
    { status: 0, stdout: '{"metadata":{"vulnerabilities":{}}}' },
    { ...report(), error: new Error('timeout') },
    { ...report(), signal: 'SIGTERM' },
    { ...report(), status: 2 },
    { ...report(), status: 1 },
    { ...report(1), status: 0 },
  ]) assert.equal(evaluateAudit(result).status, 2);
});
