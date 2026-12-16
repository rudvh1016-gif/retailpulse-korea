import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dutyFreeSources, type DutyFreeExchangeSnapshot } from '../lib/duty-free-exchange';
import { confirmInitialRate } from '../e2e-production/exchange-evidence';

const day = '2026-12-16';
const initial = '2026-12-16T04:00:37.945Z';
const now = Date.parse('2026-12-16T04:01:00Z');
const snapshot = (verifiedAt: string, generatedAt: string): DutyFreeExchangeSnapshot => ({
  mode: 'duty-free-exchange',
  collectionMode: 'AUTOMATED',
  todayKst: day,
  generatedAt,
  sources: [
    {
      vendor: 'shilla',
      lastAttemptStatus: 'SUCCESS',
      lastAttemptAt: verifiedAt,
      nextAttemptAt: null,
      errorCode: null,
      observation: {
        vendor: 'shilla',
        sourceUrl: dutyFreeSources.shilla,
        serviceDateKst: day,
        verifiedAt,
        verified: true,
        currency: 'USD',
        scope: 'INTERNET_SHOP',
        krwPerUnit: 1321.5,
      },
    },
  ],
});
const cached = snapshot('2026-12-16T02:53:10.387Z', '2026-12-16T03:58:17.819Z');
const fresh = snapshot(initial, '2026-12-16T04:00:59Z');

test('a newer server timestamp must be confirmed by an independent stored response, exactly once', async () => {
  let reads = 0;
  const read = async () => {
    reads++;
    return fresh;
  };
  for (const at of [null, 'invalid', cached.sources[0].observation!.verifiedAt, '2026-12-16T04:02:00Z']) {
    assert.equal(await confirmInitialRate(cached, at, now, read), cached);
  }
  assert.equal(reads, 0);
  assert.equal(await confirmInitialRate(cached, initial, now, read), fresh);
  assert.equal(reads, 1);
  assert.equal(await confirmInitialRate(fresh, initial, now, read), fresh);
  assert.equal(reads, 1);
});
test('unverified, older, different, wrong-day or missing evidence cannot justify changing the expected quote', async () => {
  const invalid = structuredClone(fresh);
  invalid.sources[0].observation!.verified = false;
  for (const response of [
    null,
    invalid,
    cached,
    snapshot('2026-12-16T04:00:38Z', fresh.generatedAt),
    { ...fresh, todayKst: '2026-12-15' },
  ]) {
    await assert.rejects(confirmInitialRate(cached, initial, now, async () => response));
  }
});
