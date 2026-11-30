import assert from 'node:assert/strict';
import test from 'node:test';
import {passengerReferenceSum, tomorrowTransferStatus, transferForecastTotal} from '../lib/passenger-reference-sum';

const day='2026-12-01';
for(const terminal of ['T1','T2'] as const) {
  test(`${terminal}: missing transfer changes at 17:00 KST but never becomes zero or a partial total`,()=>{
    const before=Date.parse('2026-11-30T16:59:59+09:00');
    const cutoff=Date.parse('2026-11-30T17:00:00+09:00');
    assert.equal(tomorrowTransferStatus(day,before,null,true),'scheduled');
    assert.equal(tomorrowTransferStatus(day,cutoff,null,true),'missing');
    assert.equal(tomorrowTransferStatus(day,cutoff,null,false),null);
    assert.equal(passengerReferenceSum(100,'COMPLETE',day,terminal,[]),null);
  });
  test(`${terminal}: validated positive and zero counts override the schedule`,()=>{
    for(const count of [0,15]) {
      const rows=[{terminal,serviceDate:day,expectedTransferPassengers:count}];
      const confirmed=transferForecastTotal(day,terminal,rows);
      assert.equal(confirmed,count);
      assert.equal(passengerReferenceSum(100,'COMPLETE',day,terminal,rows)?.total,100+count);
      assert.equal(tomorrowTransferStatus(day,Date.parse('2026-11-30T18:00:00+09:00'),confirmed,true),null);
    }
  });
}

test('today, later days and an invalid clock do not get tomorrow-only copy',()=>{
  const now=Date.parse('2026-11-30T16:59:00+09:00');
  for(const other of ['2026-11-30','2026-12-02','']) assert.equal(tomorrowTransferStatus(other,now,null,true),null);
  assert.equal(tomorrowTransferStatus(day,NaN,null,true),null);
});
