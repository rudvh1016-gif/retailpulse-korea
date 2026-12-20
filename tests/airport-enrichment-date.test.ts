import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectAirportFlightEnrichment} from '../lib/collector';


test('A2 requests the KST scheduled day with one bounded page',async t=>{
 const calls:URL[]=[];
 t.mock.method(globalThis,'fetch',async (url:URL|string)=>{
   calls.push(new URL(String(url)));
   return Response.json({response:{header:{resultCode:'00'},body:{items:[]}}});
 });
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-31T15:01:00Z')});
 const result=await collectAirportFlightEnrichment({DATA_GO_KR_SERVICE_KEY:'fixture'});
 assert.equal(result.status,'ERROR');
 assert.equal(calls.length,1);
 assert.equal(calls[0].searchParams.get('searchDate'),'20270101');
 assert.equal(calls[0].searchParams.get('searchdtCode'),'S');
 assert.equal(calls[0].searchParams.get('pageNo'),'1');
 assert.equal(calls[0].searchParams.get('numOfRows'),'100');
});
