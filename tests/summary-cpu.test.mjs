import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dayTotals} from '../lib/airport-mtd.ts';
import {summarizePassengerForecast} from '../lib/airport-today-summary.ts';
import {isValidKstDay,shiftKstDay} from '../lib/kst.ts';
import {readSummaryGroups} from '../lib/summary-source-cache.ts';

const day='2026-12-26';
function hourly(date) {
  const stamp=h=>h===24?shiftKstDay(date,1)+'T00:00:00+09:00':date+'T'+String(h).padStart(2,'0')+':00:00+09:00';
  return ['T1','T2'].flatMap(terminal=>Array.from({length:24},(_,h)=>({
    terminal, targetDate:date, targetStartAt:stamp(h), targetEndAt:stamp(h+1),
    expectedPassengers:h*17+(terminal==='T1'?0:4),direction:'departure',isAggregate:1,
  })));
}

test('monthly sums always agree with the full passenger timeline, including non-hourly days',()=>{
  const original=hourly(day);
  const cases=[original,original.toReversed(),original.slice(1),[original[1],...original.slice(1)],[]];
  for (const field of [{targetStartAt:'invalid'},{targetEndAt:day+'T04:30:00+09:00'},{isAggregate:0},{direction:'arrival'},{terminal:'T2'},{expectedPassengers:0}]) {
    cases.push(original.with(4,{...original[4],...field}));
  }
  const merged=[{...original[0],targetEndAt:original[1].targetEndAt},...original.slice(2)];
  cases.push(merged,[...merged.slice(0,23),{...original[24],targetEndAt:original[25].targetEndAt},...original.slice(26)]);
  for (const rows of cases) {
    const ref=summarizePassengerForecast(rows,day,'departure');
    assert.deepEqual(dayTotals(rows,day),{all:ref.total,T1:ref.totalByTerminal.T1??null,T2:ref.totalByTerminal.T2??null});
  }
});

test('compact monthly cache preserves every hourly row and rechecks the source revision',async()=>{
  let rows=Array.from({length:26},(_,i)=>hourly(shiftKstDay(day,-i))).flat();
  let at='2026-12-25T23:00:00Z',payload='';
  const calls=[];
  const db={batch:async keys=>{calls.push(keys);return keys.map(k=>({results:k==='sources'?
    [{sourceId:'INCHEON_PASSENGER_FORECAST',status:'LIVE',retrievedAt:at}]:rows}));}};
  const scope={origin:'https://local.test',cache:{
    match:async()=>payload?new Response(payload):undefined,put:async(_,r)=>{payload=await r.text();}
  }};
  const clock={now:Date.parse(day+'T00:08:38Z'),serviceDate:day,kstToday:day};
  const read=async(single=false)=>(await readSummaryGroups(db,{sources:['sources'],monthToDateRows:['month']},46,clock,scope,single)).rows.monthToDateRows;
  assert.deepEqual(await read(),rows);
  assert.ok(payload.length<JSON.stringify(rows).length/2,'avoid serializing repeated field names and timestamps on the full monthly path');
  assert.deepEqual(await read(),rows);
  assert.deepEqual(calls.at(-1),['sources']);
  const damaged=JSON.parse(payload);
  damaged.monthToDateRows.rows[0].hourlyCounts.pop();
  payload=JSON.stringify(damaged);
  assert.deepEqual(await read(),rows);
  assert.deepEqual(calls.at(-1),['month'],'a truncated day must be read again, never padded');
  assert.deepEqual(await read(),rows);
  assert.deepEqual(calls.at(-1),['sources']);
  const missingDay=JSON.parse(payload);
  missingDay.monthToDateRows.rows.pop();
  payload=JSON.stringify(missingDay);
  assert.deepEqual((await read()).length,rows.length);
  assert.deepEqual(calls.at(-1),['month'],'an entire lost day must invalidate the copy');
  const missingCounts=JSON.parse(payload);
  delete missingCounts.monthToDateRows.rows[0].hourlyCounts;
  payload=JSON.stringify(missingCounts);
  assert.deepEqual(await read(),rows);
  assert.deepEqual(calls.at(-1),['month']);
  const previous=rows;
  rows=hourly(day);
  assert.deepEqual(await read(true),rows);
  assert.deepEqual(calls.at(-1),['sources','month']);
  assert.deepEqual(await read(),previous);
  rows=previous.slice(1);at='2026-12-25T23:01:00Z';
  assert.deepEqual(await read(),rows);
  assert.deepEqual(calls.at(-1),['month']);
  assert.deepEqual(await read(),rows);
  assert.deepEqual(calls.at(-1),['sources']);
});
test('calendar validation agrees with UTC rollover across century years and invalid inputs',()=>{
  for (const year of ['0000','0001','0099','0100','0400','1900','2000','2026','2028','2100','2400','9999']) {
    for(let m=0;m<=13;m++)for(const d of [0,1,28,29,30,31,32]){
      const k=year+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
      assert.equal(isValidKstDay(k),new Date(Date.UTC(Number(year),m-1,d)).toISOString().slice(0,10)===k,k);
    }
  }
  for(const bad of [false,null,1,{},'2026-02-01z','2026-1-01','2026-02-31',' 2026-12-24'])assert.equal(isValidKstDay(bad),false);
});
