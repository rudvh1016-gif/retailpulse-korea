import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeAirportTravelSnapshot, projectAirportTravelSnapshot } from '../lib/airport-travel-snapshot';

const now = Date.parse('2026-12-08T15:22:00Z');
const checked = '2026-12-08T15:08:09Z';
const day = '2026-12-09';
const summary = {
 mode: 'live-summary', todayKst:day, serviceDateKst:day, generatedAt:checked, areas:{},
 airport: {
  forecastCoverage:{all:'COMPLETE'}, todayExpectedPassengersTotal:91316, passengerForecastRetrievedAt:checked,
  scheduledBriefing:{serviceDateKst:day,basis:'OFFICIAL_DEPARTURE_SCHEDULE',capped:false,ranking:{all:{totalFlights:545,retrievedAt:checked}}},
  congestion:[
   {terminal:'T1',zone:'DG1_E',waitTimeRaw:'0',waitTimeMinutes:0,observedAt:'2026-12-09T00:08:00+09:00',freshness:'LIVE',collectionStatus:'LIVE'},
   {terminal:'T2',zone:'DG1_A',waitTimeRaw:'60+',waitTimeMinutes:60,observedAt:'2026-12-09T00:19:00+09:00',freshness:'LIVE',collectionStatus:'LIVE'},
  ],
 },
};
const exchange = {
 mode:'duty-free-exchange',collectionMode:'AUTOMATED',
 sources:[{vendor:'koreaexim',lastAttemptStatus:'SUCCESS',observation:{vendor:'koreaexim',serviceDateKst:day,currency:'USD',scope:'DUTY_FREE_REFERENCE',publicationDateKst:'2026-12-08',dateEvidence:'PREVIOUS_PUBLICATION',
  krwPerUnit:1315.2,verifiedAt:checked,verified:true,sourceUrl:'https://www.koreaexim.go.kr/wg/HPHKWG057M01'}}],
};
const monthly = {
 status:'READY', current:{ROUTE_COUNTRY_PASSENGERS:{operationId:'ROUTE_COUNTRY_PASSENGERS',month:'2026-11',retrievedAt:checked,rows:[
  {label:'일본',departures:714000,aggregate:false},{label:'전체',departures:3030000,aggregate:true},
 ]}},
 previous:{ROUTE_COUNTRY_PASSENGERS:{operationId:'ROUTE_COUNTRY_PASSENGERS',month:'2026-10',retrievedAt:checked,rows:[
  {label:'일본',departures:700000,aggregate:false},
 ]}},
};

test('projects date-qualified forecasts, uncapped schedules, checkpoints, Exim Bank and comparable official route rows',()=>{
 const result=projectAirportTravelSnapshot(summary,exchange,monthly,now);
 assert.deepEqual(result.passengers,{day,checkedAt:checked,value:91316});
 assert.deepEqual(result.flights,{day,checkedAt:checked,value:545,basis:'OFFICIAL_DEPARTURE_SCHEDULE'});
 assert.equal(result.wait?.value,60);
 assert.equal(result.wait?.lowerBound,true);
 assert.equal(result.rate?.value,1315.2);
 assert.equal(result.rate?.publicationDateKst,'2026-12-08');
 assert.deepEqual(result.routes?.rows,[{code:'JP',label:'일본',departures:714000,previousDepartures:700000}]);
});

test('rejects mismatched dates, truncated summaries and malformed or closed observations',()=>{
 const incomplete={...summary,airport:{...summary.airport,forecastCoverage:{all:'PARTIAL'},
  scheduledBriefing:{...summary.airport.scheduledBriefing,capped:true},
  congestion:[{...summary.airport.congestion[0],waitTimeRaw:'-',waitTimeMinutes:0}]}};
 const result=projectAirportTravelSnapshot(incomplete,null,null,now);
 assert.equal(result.passengers,undefined);
 assert.equal(result.flights,undefined);
 assert.equal(result.wait,undefined);
 assert.equal(projectAirportTravelSnapshot({...summary,serviceDateKst:'2026-12-08'},null,null,now).passengers,undefined);
});

test('refresh merges every source independently and keeps original evidence during failed or older reads',()=>{
 const previous=projectAirportTravelSnapshot(summary,exchange,monthly,now);
 const updated=projectAirportTravelSnapshot({...summary,airport:{...summary.airport,passengerForecastRetrievedAt:'2026-12-08T15:20:00Z',todayExpectedPassengersTotal:91800}},null,null,now);
 assert.equal(mergeAirportTravelSnapshot(previous,updated).passengers?.value,91800);
 assert.deepEqual(mergeAirportTravelSnapshot(updated,previous).passengers,updated.passengers);
 assert.deepEqual(mergeAirportTravelSnapshot(previous,updated).rate,previous.rate);
 assert.deepEqual(mergeAirportTravelSnapshot(previous,{}),previous);
});


test('an expired serving cache keeps last-good metrics when all three stored reads fail',async t=>{
 const {airportTravelRequest,loadAirportTravelSnapshot}=await import('../lib/airport-travel-snapshot-server');
 const origin='https://example.test';
 let attempts=0;
 const held=projectAirportTravelSnapshot(summary,exchange,monthly,now);
 let saved:Response|null=null;
 const pending:Promise<unknown>[]=[];
 const original=Object.getOwnPropertyDescriptor(globalThis,'caches');
 Object.defineProperty(globalThis,'caches',{configurable:true,value:{default:{
  match:async()=>Response.json({checkedAt:Date.now()-120_000,snapshot:held}),
  put:async (_request:Request,response:Response)=>{saved=response;},
 }}});
 t.after(()=>{
  if(original)Object.defineProperty(globalThis,'caches',original);
  else Reflect.deleteProperty(globalThis,'caches');
 });
 const result=await airportTravelRequest.run({
  request:new Request(origin+'/ko'),
  read:async request=>{
   assert.equal(new URL(request.url).origin,origin);
   attempts++;
   return new Response(null,{status:503});
  },
  waitUntil:task=>pending.push(task),
 },loadAirportTravelSnapshot);
 await Promise.all(pending);
 assert.equal(attempts,3);
 assert.deepEqual(result?.snapshot,held);
 assert.ok(saved);
 assert.deepEqual((await (saved as Response).json()).snapshot,held);
});
