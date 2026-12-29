import test from 'node:test';
import assert from 'node:assert/strict';
import { airportFetch, connectTimeout } from '../scripts/airport-transport.ts';
import { fetchOfficialJson, DATA_GO_KR_LOW_CALL_POLICY } from '../lib/source-adapters.ts';
import { collectAirportFacilities } from '../lib/airport-facilities.ts';
import { collectAirportMonthlyStats } from '../lib/airport-monthly-stats.ts';

test('the facility and monthly clients also use the scoped transport and stop on an auth error',async t=>{
  const fallback=t.mock.method(globalThis,'fetch',async()=>new Response('',{status:403}));
  for (const collect of [collectAirportFacilities,collectAirportMonthlyStats]) {
    const calls=[];
    const result=await collect({DATA_GO_KR_SERVICE_KEY:'test-only',AIRPORT_FETCH:airportFetch(async (input,init)=>{
      calls.push(init);
      return new Response('',{status:403});
    })},new Date('2026-12-29T03:35:00Z'));
    assert.equal(calls.length,1);
    assert.equal(result.providerRequests,1);
    assert.equal(typeof calls[0].dispatcher.dispatch,'function');
  }
  assert.equal(fallback.mock.callCount(),0);
});

test('only airport gateway calls use the longer connect budget, preserving a single request and outer abort', async()=>{
  const calls=[];
  const fetcher=airportFetch(async (input, init)=>{
    calls.push({input,init});
    return Response.json({ok:true});
  });
  const url=new URL('https://apis.data.go.kr/B551177/statusOfDepartureCongestion/getDepartureCongestion');
  assert.deepEqual(await fetchOfficialJson(url,{...DATA_GO_KR_LOW_CALL_POLICY,fetchImpl:fetcher}),{ok:true});
  assert.equal(calls.length,1);
  assert.equal(calls[0].input,url);
  assert.equal(typeof calls[0].init.dispatcher.dispatch,'function');
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.ok(connectTimeout>10_000 && connectTimeout<DATA_GO_KR_LOW_CALL_POLICY.timeoutMs);
  const init={signal:AbortSignal.timeout(100)};
  for (const other of ['https://api.cloudflare.com/client/v4','https://apis.data.go.kr.example.com/B551177/x',
    'http://apis.data.go.kr/B551177/x','https://apis.data.go.kr/1360000/kma','https://apis.data.go.kr:8080/B551177/x']) {
    await fetcher(other,init);
    assert.equal(calls.at(-1).init,init);
  }
});

test('a stalled first connection still hands off without consuming a second provider request',async()=>{
  let calls=0;
  const fetchImpl=airportFetch(async()=>{
    calls++;
    throw new TypeError('fetch failed',{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}});
  });
  await assert.rejects(fetchOfficialJson(new URL('https://apis.data.go.kr/B551177/terminal2'),
    {...DATA_GO_KR_LOW_CALL_POLICY, fetchImpl, stopOnInitialConnectTimeout:true}),
    error=>error.causeCode==='UND_ERR_CONNECT_TIMEOUT' && error.attempts===1);
  assert.equal(calls,1);
});
