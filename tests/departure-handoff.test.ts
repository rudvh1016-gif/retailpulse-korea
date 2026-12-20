import assert from 'node:assert/strict';
import test from 'node:test';
import {advanceDepartures,completeHandoff,historicalDepartures} from '../lib/departure-handoff';

const day='2026-12-20',at=Date.parse(day+'T00:00:00+09:00');
const retrievedAt='2026-12-19T00:19:53.889Z';
const scheduled=[['T1',88],['CONCOURSE',223],['T2',267]].map(([terminal,flights])=>({terminal,flights,retrievedAt}));
const held={serviceDateKst:day,basis:'OFFICIAL_DEPARTURE_SCHEDULE',capped:false,scheduled,
  ranking:{all:{totalFlights:578,retrievedAt}}} as Parameters<typeof advanceDepartures>[0] & object;
test('midnight uses one official timetable per building with no waiting for a failed collector',()=>{
 for (const [scope,n] of [['all',578],['T1',88],['CONCOURSE',223],['T2',267]] as const) {
   assert.equal(advanceDepartures(held,day,scope,at-1),null);
   assert.equal(advanceDepartures(held,day,scope,at)?.flights,n);
   assert.equal(advanceDepartures(held,day,scope,at+86_400_000),null);
 }
});
test('partial terminal, duplicate, stale date, wrong basis, invalid and future receipts cannot supply full totals',()=>{
 for(const change of [{serviceDateKst:'2026-12-19'},{basis:'PARTIAL_SCHEDULE'},{capped:true},{scheduled:scheduled.slice(1)},
    {scheduled:[...scheduled,scheduled[0]]},...[-1,0,267.1,NaN].map(flights=>({scheduled:[...scheduled.slice(0,2),{...scheduled[2],flights}]})),
    ...['invalid','2026-12-20T00:00:00Z'].map(stamp=>({scheduled:[...scheduled.slice(0,2),{...scheduled[2],retrievedAt:stamp}]}))]){
   assert.equal(advanceDepartures({...held,...change} as typeof held,day,'all',at),null);
 }
 const only={...held,scheduled:held.scheduled.slice(2)};
 assert.equal(advanceDepartures(only,day,'T2',at)?.flights,267);
 assert.equal(advanceDepartures(only,day,'T1',at),null);
});
test('prior number remains separate from a missing selected count',()=>{
 const previous={day,previousDay:'2026-12-13',flights:{T2:261},selectedFlights:null} as Parameters<typeof historicalDepartures>[0] & object;
 assert.equal(historicalDepartures(previous,day,'T2'),261);
 assert.equal(historicalDepartures(previous,day,'all'),null);
 assert.equal(historicalDepartures({...previous,previousDay:'2026-12-14'},day,'T2'),null);
});
test('never replace a held timetable with a partial or inconsistent scan',()=>{
 const totals={T1:173,CONCOURSE:142,T2:267,all:582};
 assert.equal(completeHandoff(totals),true);
 for(const override of [{T1:0},{T2:0},{CONCOURSE:0},{all:581},{T1:0.1},{T2:NaN}])
   assert.equal(completeHandoff({...totals,...override}),false);
});
