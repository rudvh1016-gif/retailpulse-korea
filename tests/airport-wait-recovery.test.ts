import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAirportCongestionT2, safeSourceFailureDetail } from '../lib/source-adapters';
import { homeCheckpointFallback } from '../lib/airport-home-wait';
import { activeCheckpointWaits } from '../lib/airport-queue-representatives';
import { checkpointLayout } from '../lib/airport-checkpoint-layout';

const at = '2026-10-01T11:24:00Z';
const gate = {
  terminalId: 'P03',
  gateId: 'DG1_A',
  occurtime: '20261001202000',
  waitTime: '60+',
  waitLength: '12',
};
const row = {
  terminal: 'T2',
  zone: 'DG1_A',
  observedAt: '2026-10-01T20:20:00+09:00',
  waitTimeMinutes: 12,
  waitTimeRaw: '12',
  freshness: 'STALE',
  collectionStatus: 'FAILED' as const,
};

test('T2 identifies the rejected field without reproducing provider contents', async () => {
  for (const [key, value, shape] of [
    ['terminalId', 'private-field', 'text13'],
    ['gateId', null, 'missing'],
    ['waitLength', undefined, 'missing'],
    ['waitLength', '', 'empty'],
    ['occurtime', 'not-a-date', 'text10'],
  ] as const) {
    await assert.rejects(normalizeAirportCongestionT2({ ...gate, [key]: value }, at), (e: unknown) => {
      const detail = safeSourceFailureDetail(e);
      assert.ok(detail.includes('schemaField=' + key + ':' + shape), detail);
      assert.doesNotMatch(detail, /private-field|not-a-date|DG1_A/);
      return true;
    });
  }
});
test('T2 keeps the same exact observation for integer and digit-string fields without inventing zeros', async () => {
  const expected = await normalizeAirportCongestionT2(gate, at);
  const numeric = await normalizeAirportCongestionT2({ ...gate, waitLength: 12 }, at);
  assert.deepEqual(numeric, expected);
  assert.equal(numeric.waitTimeMinutes, null);
  assert.equal(numeric.waitTimeRaw, '60+');
  assert.equal(
    (await normalizeAirportCongestionT2({ ...gate, waitLength: 0, waitTime: 8 }, at)).waitTimeMinutes,
    8,
  );
  for (const waitLength of [
    null,
    undefined,
    '',
    true,
    -1,
    1.2,
    '-7',
    '1,',
    '-',
    '1e3',
    {},
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    await assert.rejects(normalizeAirportCongestionT2({ ...gate, waitLength }, at));
  }
});
test('T2 rejects invalid calendar rollovers and hours rather than borrowing another observation day', async () => {
  for (const occurtime of [
    '20260230121200',
    '2026-02-30T12:00:00+09:00',
    '2026-10-01T24:00:00Z',
    '202604310001',
    '20261218240000',
    '202612180860',
    '20261218',
    '202610',
  ]) {
    await assert.rejects(normalizeAirportCongestionT2({ ...gate, occurtime }, at));
  }
});
test('qualified T2 timestamps preserve their instant across UTC and Korean time', async () => {
  for (const occurtime of ['2026-10-01T20:20:00+09:00', '2026-10-01T11:20:00Z', '2026-10-01T11:20:00.000Z']) {
    const result = await normalizeAirportCongestionT2({ ...gate, occurtime }, at);
    assert.equal(result.observedAt, '2026-10-01T11:20:00.000Z');
  }
});
test('only a verified past observation can supply a clock, a failed refresh cannot', () => {
  const now = Date.parse(at);
  assert.deepEqual(activeCheckpointWaits([row], now, 'T2'), []);
  assert.deepEqual(homeCheckpointFallback('T2', [row], now), { observedAt: null });
  const stale = { ...row, collectionStatus: 'LIVE' as const };
  assert.deepEqual(homeCheckpointFallback('T2', [stale], now), { observedAt: row.observedAt });
  assert.deepEqual(homeCheckpointFallback('T1', [row], now), { observedAt: null });
  for (const observedAt of ['invalid', '2026-10-01T20:28:00+09:00', '2026-02-30T12:00:00Z', '2026-09-30T24:00:00Z']) {
    assert.deepEqual(homeCheckpointFallback('T2', [{ ...stale, observedAt }], now), { observedAt: null });
  }
  assert.equal(
    homeCheckpointFallback('T2', [{ ...row, observedAt: at, freshness: 'LIVE', collectionStatus: 'LIVE' }], now),
    null,
  );
});
test('conflicting collection states at the same time do not win by row order', () => {
  const live = { ...row, freshness: 'LIVE', collectionStatus: 'LIVE' as const };
  const error = { ...row, freshness: 'LIVE' };
  for (const values of [
    [live, error],
    [error, live],
  ]) {
    assert.equal(
      checkpointLayout('T2', values)
        .flat()
        .find((slot) => slot.key === '1A')?.ambiguous,
      true,
    );
    assert.equal(activeCheckpointWaits(values, Date.parse(at), 'T2').length, 0);
  }
});
