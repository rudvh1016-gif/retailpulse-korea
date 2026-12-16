import assert from 'node:assert/strict';
import test from 'node:test';
import { expectedExchangeTime } from '../e2e-production/exchange-evidence';

const api = { day: '2026-12-16', amount: '1,321.50원', verifiedAt: '2026-12-16T02:53:10.387Z' };
const newer = '2026-12-16T04:00:37.945Z';
const initial = { ...api, verifiedAt: newer, headerTime: newer };
const cache = { age: '199', date: 'Wed, 16 Dec 2026 04:01:37 GMT' };

test('a cached quote cannot supersede an exact newer server quote for the same price and day', () => {
  assert.equal(expectedExchangeTime(api, initial, cache), newer);
  assert.equal(expectedExchangeTime({ ...api, verifiedAt: newer }, { ...initial, verifiedAt: api.verifiedAt, headerTime: api.verifiedAt }, cache), newer);
  assert.equal(expectedExchangeTime(api, null, cache), api.verifiedAt);
});

test('no alternate clock without a proved cache interval and matching server evidence', () => {
  for (const age of [null, '0', '12', '-1', '199x']) {
    assert.equal(expectedExchangeTime(api, initial, { ...cache, age }), api.verifiedAt);
  }
  assert.equal(expectedExchangeTime(api, initial, { ...cache, date: null }), api.verifiedAt);
  for (const change of [
    { day: '2026-12-15' }, { amount: '1,321.51원' }, { headerTime: api.verifiedAt },
    { verifiedAt: null }, { verifiedAt: 'bad', headerTime: 'bad' },
    { verifiedAt: '2026-12-16T04:02:00Z', headerTime: '2026-12-16T04:02:00Z' },
  ]) assert.equal(expectedExchangeTime(api, { ...initial, ...change }, cache), api.verifiedAt);
});
