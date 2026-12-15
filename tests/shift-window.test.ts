import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShiftWindow, type ShiftWindowInput } from '../lib/shift-window';
import type { MapFlightRow } from '../lib/airport-departure-map';

const day = '2026-12-15';
const at = (time: string) => `${day}T${time}:00+09:00`;
const retrievedAt = at('00:23');
const row = (id: string, time: string, gate: string | null = '268', terminal = 'T2'): MapFlightRow => ({
  physicalFlightId: id, scheduledAt: at(time), direction: 'departure', status: 'scheduled',
  retrievedAt, terminal, gate,
});
function input(flights: MapFlightRow[], time = '08:00'): ShiftWindowInput {
  return {
    day, nowIso: at(time), terminal: 'T2', side: 'EAST', hours: null,
    flights: { mode: 'live-flights', serviceDateKst: day, basis: 'COLLECTED_FLIGHT_RECORDS',
      retrievedAt, truncated: false, flights },
    weekReference: { day, previousDay: '2026-12-08', passengers: { all: null, T1: null, T2: null },
      flights: null, selectedFlights: { all: flights.length, T2: flights.length, T1: 0, CONCOURSE: 0 },
      selectedFlightSnapshot: { day, retrievedAt, provisional: true } },
  };
}

test('T2 15 Dec: the saved side includes central gates in both hours', () => {
  function hour(time: string, east: number, centre: number, west: number) {
    return [east, centre, west].flatMap((n, side) => Array.from({ length: n }, (_, i) =>
      row(`${time}-${side}-${i}`, time, ['268', '250', '225'][side])));
  }
  const data = input([...hour('08:00', 9, 1, 16), ...hour('09:00', 12, 1, 13),
    ...hour('18:00', 7, 2, 14), ...hour('19:00', 9, 0, 7)]);
  const counts = (nowIso: string, side: 'EAST' | 'WEST') => {
    const value = buildShiftWindow({ ...data, nowIso, side })!;
    return [value.current.total, value.next?.total, value.current.area, value.next?.area];
  };
  assert.deepEqual(counts(at('08:00'), 'EAST'), [26, 26, 10, 13]);
  assert.deepEqual(counts(at('08:00'), 'WEST'), [26, 26, 17, 14]);
  assert.deepEqual(counts(at('18:00'), 'EAST'), [23, 16, 9, 9]);
  assert.deepEqual(counts(at('18:00'), 'WEST'), [23, 16, 16, 7]);
});

test('KST minute windows include the exact start and exclude the end, even from a UTC clock', () => {
  const data = input(['08:16', '08:17', '09:16', '09:17', '10:17'].map(time => row(time, time)));
  const value = buildShiftWindow({ ...data, nowIso: '2026-12-14T23:17:42Z', checkedAt: at('07:00') });
  assert.deepEqual(value?.current, { startAt: at('08:17'), endAt: at('09:17'), total: 2, area: 2 });
  assert.deepEqual(value?.next, { startAt: at('09:17'), endAt: at('10:17'), total: 1, area: 1 });
  assert.equal(value?.retrievedAt, retrievedAt);
  assert.equal(value?.checkedAt, at('07:00'));
});

test('use the latest physical departure before filtering, without arrivals or cancellations', () => {
  const data = input([row('a', '08:30'), row('b', '09:00')]);
  data.flights!.flights.push(
    { ...row('b', '08:30'), retrievedAt: at('00:01') }, row('a', '08:30'),
    { ...row('cancel', '08:50'), status: 'cancelled' }, { ...row('in', '08:45'), direction: 'arrival' },
  );
  const value = buildShiftWindow(data)!;
  assert.deepEqual([value.current.total, value.next?.total], [1, 1]);
});

test('T1 includes the concourse only in terminal totals and no terminal means the whole airport', () => {
  const data = input([row('main', '08:05', '9', 'T1'), row('train', '08:15', '107', 'CONCOURSE'), row('other', '08:20')]);
  data.weekReference!.selectedFlights = { all: 3, T1: 1, CONCOURSE: 1, T2: 1 };
  const t1 = buildShiftWindow({ ...data, terminal: 'T1' });
  assert.equal(t1?.current.total, 2);
  assert.equal(t1?.current.area, 1);
  const all = buildShiftWindow({ ...data, terminal: 'all', side: null });
  assert.equal(all?.current.total, 3);
  assert.equal(all?.current.area, null);
  assert.equal(all?.next?.total, 0);
});

test('unplaced gates withhold only that area, not a verified terminal or a later zero', () => {
  const data = input([row('unplaced', '08:00', null)]);
  const value = buildShiftWindow(data)!;
  assert.equal(value.current.total, 1);
  assert.equal(value.current.area, null);
  assert.equal(value.next?.area, 0);
  data.flights!.flights[0].terminal = null;
  data.weekReference!.selectedFlights!.T2 = 0;
  assert.equal(buildShiftWindow(data), null);
});

test('never compare different service days or count the minutes after midnight as zero', () => {
  const data = input([row('late', '23:40')], '22:00');
  assert.equal(buildShiftWindow(data)?.next?.total, 1);
  assert.equal(buildShiftWindow({ ...data, nowIso: at('22:30') })?.next, null);
  const final = buildShiftWindow({ ...data, nowIso: at('23:00') });
  assert.equal(final?.current.endAt, '2026-12-16T00:00:00+09:00');
  assert.equal(final?.current.total, 1);
  assert.equal(final?.next, null);
  for (const nowIso of [at('23:01'), '2026-12-14T08:00:00+09:00', '2026-12-16T08:00:00+09:00', 'invalid']) {
    assert.equal(buildShiftWindow({ ...data, nowIso }), null);
  }
});

test('a finished or invalid shift does not inherit the current clock', () => {
  const data = input([row('after', '08:30')], '08:30');
  assert.equal(buildShiftWindow({ ...data, hours: { open: '06:00', close: '08:30' } }), null);
  assert.equal(buildShiftWindow({ ...data, hours: { open: '24:30', close: '08:30' } }), null);
  assert.equal(buildShiftWindow({ ...data, hours: { open: '08:30', close: '08:30' } })?.current.total, 1);
  assert.equal(buildShiftWindow({ ...data, hours: { open: '08:30', close: '19:30' } })?.current.total, 1);
});

test('unverified detail or a daily card alone cannot establish a zero for the next hour', () => {
  const data = input([row('outside', '11:30')]);
  assert.equal(buildShiftWindow(data)?.current.total, 0);
  const flights = data.flights!, reference = data.weekReference!;
  for (const change of [
    { flights: undefined }, { flights: null }, { weekReference: null },
    { flights: { ...flights, truncated: true } },
    { flights: { ...flights, basis: 'OFFICIAL_DEPARTURE_SCHEDULE' } },
    { flights: { ...flights, serviceDateKst: '2026-12-14' } },
    { flights: { ...flights, retrievedAt: at('00:24') } },
    { flights: { ...flights, flights: [] } },
    { weekReference: { ...reference, selectedFlightSnapshot: undefined, selectedFlights: null,
      selectedCardSnapshot: { ...reference.selectedFlightSnapshot!, totals: reference.selectedFlights! } } },
  ]) assert.equal(buildShiftWindow({ ...data, ...change }), null);
});

test('withhold contradictory clocks and avoid mixing a terminal fallback into the records', () => {
  const data = input([row('one', '08:45')]);
  assert.equal(buildShiftWindow({ ...data, checkedAt: at('00:01') }), null);
  assert.equal(buildShiftWindow({ ...data, checkedAt: at('08:01') }), null);
  data.flights!.terminalFallbacks = {
    CONCOURSE: { basis: 'OFFICIAL_DEPARTURE_SCHEDULE', flights: [row('other', '08:20', '107', 'CONCOURSE')],
      retrievedAt, truncated: false },
  };
  assert.equal(buildShiftWindow(data)?.current.total, 1);
  assert.equal(buildShiftWindow({ ...data, terminal: 'T1', side: null }), null);
  assert.equal(buildShiftWindow({ ...data, terminal: 'all', side: null }), null);
});
