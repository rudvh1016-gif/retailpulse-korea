import test from 'node:test';
import assert from 'node:assert/strict';
import {isCurrentOperationalSource} from '../lib/source-census';
import {storageQuota} from '../lib/storage-inventory';
import {quotaSeverity} from '../lib/operational-health';

test('current operational inventory skips archived sources but still detects new providers', () => {
  const observed = ['KASI_PUBLIC_HOLIDAYS','INCHEON_FLIGHT_DETAIL','SEOUL_CITYDATA_PPLTN','SEOUL_SUBWAY_RIDERSHIP','UNKNOWN_API'];
  assert.deepEqual(observed.filter(isCurrentOperationalSource), ['INCHEON_FLIGHT_DETAIL','SEOUL_SUBWAY_RIDERSHIP','UNKNOWN_API']);
});

test('D1 space is graded per binding and a full primary cannot be diluted by the spare DB', () => {
  const db = storageQuota('DB',493_895_680);
  const overflow = storageQuota('A4_OVERFLOW_DB',26_591_232);
  assert.equal(db.level,'EMERGENCY');
  assert.equal(db.basis,'OFFICIAL_USAGE');
  assert.equal(overflow.level,'NORMAL');
  assert.notEqual(db.resource,overflow.resource);
  assert.equal(quotaSeverity([db,overflow]),'ERROR');
  for(const unknown of [undefined,null,'',-1,NaN,0]) {
    assert.equal(storageQuota('DB',unknown).level,'UNKNOWN');
    assert.equal(quotaSeverity([db,storageQuota('A4_OVERFLOW_DB',unknown)]),'ERROR');
  }
});
