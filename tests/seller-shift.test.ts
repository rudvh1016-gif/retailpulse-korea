import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareBands, rankWindows, hourBands, type Point, shiftFacts, rollingArea } from '../lib/seller-shift';
import { AIRPORT_SIDES_VERSION } from '../lib/airport-sides';
const points = (hour: number, e: number, w: number, c: number): Point[] =>
  ['EAST', 'WEST', 'CENTER'].flatMap((side, i) =>
    Array.from({ length: [e, w, c][i] }, () => ({ at: hour * 60, side: side as Point['side'], country: 'JP' })),
  );
test('opposing directions, centre inclusion and equal terminal do not mix', () => {
  const bands = hourBands([...points(18, 7, 14, 2), ...points(19, 9, 7, 0)], 1080, 1200);
  const diff = compareBands(bands, 'EAST', 1080)!;
  assert.deepEqual(diff.rows.map((r) => [r.key, r.a, r.b, r.rate]).slice(0, 5), [
    ['ALL', 23, 16, -30],
    ['EAST', 7, 9, 29],
    ['WEST', 14, 7, -50],
    ['CENTER', 2, 0, -100],
    ['EAST+', 9, 9, 0],
  ]);
  assert.equal(compareBands(bands, 'EAST+', 1080)?.delta, 0);
  const flat = hourBands([...points(8, 9, 16, 1), ...points(9, 12, 13, 1)], 480, 600);
  assert.equal(compareBands(flat, 'EAST', 497)?.delta, 3);
  assert.equal(compareBands(flat, 'EAST', 545), null);
  assert.equal(compareBands(hourBands(points(9, 1, 0, 0), 480, 600), 'EAST', 480)?.rows[1].rate, null);
  assert.equal(compareBands(hourBands(points(9, 1, 0, 0), 510, 600), 'EAST', 510), null);
  assert.equal(
    compareBands(hourBands([{ at: 550, side: 'UNVERIFIED', country: null }], 480, 600), 'EAST', 480),
    null,
  );
});
test('end exclusive, non-overlap, clipped hours, forecast tie, missing forecast', () => {
  assert.deepEqual(
    hourBands([], 390, 510).map((x) => [x.start, x.end]),
    [
      [390, 420],
      [420, 480],
      [480, 510],
    ],
  );
  assert.equal(rankWindows([], 500, 515, 20).length, 0);
  assert.equal(rankWindows([], 500, 520, 20).length, 1);
  assert.equal(rankWindows([...points(9, 2, 0, 0)], 520, 560, 20)[0].count, 0);
  assert.deepEqual(
    rankWindows(
      [],
      520,
      580,
      20,
      new Map([
        [480, 120],
        [540, 110],
      ]),
    ).map((x) => x.start),
    [540, 560],
  );
  assert.equal(rankWindows([], 520, 580, 20, new Map([[540, 100]]))[0].start, 520);
  assert.equal(rankWindows([], 520, 580, 20, new Map(), [{ start: 520, end: 540 }])[0].start, 540);
});
test('complete physical rows use the same gate rules for primary and comparison', () => {
  const day = '2026-12-14',
    nowIso = day + 'T06:00:00+09:00';
  const rows = Array.from({ length: 151 }, (_, i) => ({
    direction: 'departure',
    terminal: 'T2',
    scheduledAt: day + 'T08:25:00+09:00',
    physicalFlightId: String(i),
    gate: i < 74 ? '268' : '225',
    airportCode: 'NRT',
    retrievedAt: nowIso,
  }));
  const input = {
    day,
    terminal: 'T2',
    side: 'EAST',
    hours: { open: '06:30', close: '15:30' },
    nowIso,
    history: [],
    flights: {
      mode: 'live-flights',
      serviceDateKst: day,
      retrievedAt: nowIso,
      truncated: false,
      basis: 'COLLECTED_FLIGHT_RECORDS',
      flights: [...rows, rows[0], { ...rows[0], direction: 'arrival', physicalFlightId: 'inbound' }],
    },
    weekReference: {
      day,
      selectedFlights: { all: 151, T1: 0, T2: 151, CONCOURSE: 0 },
      selectedFlightSnapshot: { day, provisional: true, retrievedAt: nowIso },
    },
  } as const;
  const result = shiftFacts(input as never, 'EAST+');
  assert.equal(result.area?.length, 74);
  assert.equal(result.all?.length, 151);
  const window = {
    day,
    terminal: 'T2',
    side: 'EAST',
    checkedAt: nowIso,
    retrievedAt: nowIso,
    current: { startAt: day + 'T08:15:00+09:00', endAt: day + 'T09:15:00+09:00', total: 151, area: 74 },
    next: null,
  } as const;
  const central = {
    ...input,
    flights: { ...input.flights, flights: rows.map((r, i) => (i === 0 ? { ...r, gate: '250' } : r)) },
  };
  assert.equal(rollingArea(central as never, 'EAST', window), '동편만 73편');
  assert.equal(rollingArea(central as never, 'EAST+', window), undefined);
  assert.equal(rollingArea(central as never, 'EAST', { ...window, day: '2026-12-15' }), null);
  assert.equal(shiftFacts({ ...input, day: '2026-12-15' } as never, 'EAST+').area, null);
  assert.ok(AIRPORT_SIDES_VERSION);
});

import { recent, repeated, pending, listed, empty, nameOf, type Task } from '../lib/seller-device';
import { closingText, sample, type ClosingData } from '../lib/seller-report';
import { sendHandoff, teamUrl } from '../lib/seller-kakao';
import { handoffDocument, compactHandoff } from '../lib/shift-handoff';
test('task library and consent use independent dates, no defaults or resurrected one-off jobs', () => {
  const t: Task = { name: '시착용 트레이 닦기', minutes: 15, repeat: 'once', id: 'a', chosen: '2026-12-13' };
  const book = {
    ...empty(),
    tasks: [t, { ...t, id: 'pack', chosen: undefined, name: '포장재 미리 보충', hidden: true }],
  };
  assert.equal(pending(empty(), '2026-12-13').length, 0);
  assert.ok(!listed(book).some((x) => x.name.includes('포장')));
  assert.deepEqual(pending(book, '2026-12-14'), [t]);
  assert.equal(nameOf('시착용  트레이 닦기 '), t.name);
  for (const bad of ['a\nb', 'a\tb', 'x'.repeat(41)]) assert.equal(nameOf(bad), '');
  t.done = '2026-12-14';
  assert.equal(pending(book, '2026-12-15').length, 0);
  t.repeat = 'every';
  assert.equal(pending(book, '2026-12-15').length, 1);
  const rows = ['2026-09-01', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-14'].map((day) => ({
    day,
    span: { start: 540, end: 600 },
    compare: true,
    tasks: ['a'],
  }));
  const kept = recent(rows, '2026-12-14');
  assert.equal(kept.length, 3);
  assert.equal(repeated(kept)?.hits, 3);
  kept[0].compare = false;
  assert.equal(repeated(kept), null);
});
test('closing uses local denominator, not terminal, without replacing free text', () => {
  const data = {
    day: '2026-12-16',
    today: '2026-12-16',
    flights: null,
    nowIso: '2026-12-16T09:00:00+09:00',
    side: 'EAST',
    terminal: 'T2',
    zone: 'EAST',
    history: [],
    hours: null,
    all: points(9, 50, 214, 0),
    area: points(9, 50, 0, 0).map((x, i) => (i < 29 ? x : { ...x, country: 'US' })),
  } as ClosingData;
  const t = {
    ...sample('일'),
    body: '창구 22 [전체·출발 편수] / [구역·출발 편수] 중 [목적지] [구역·목적지 편수·비중]',
  };
  assert.match(closingText(data, t).text, /창구 22 264편 \/ 50편 중 일본행 29편\(58%\)/);
  assert.match(closingText({ ...data, area: [] }, t).text, /확인 필요/);
  assert.match(closingText(data, sample('주')).text, /2026-12-14–2026-12-16 누계/);
  assert.match(closingText(data, { ...sample('월'), previous: true }).text, /2026-11-01–2026-11-30/);
});
test('only an explicitly selected task is sent to the Kakao text template, with the team link', () => {
  const short = compactHandoff(
    handoffDocument('2026-12-16', 'T2', null, null),
    '2026-12-16',
    true,
    '시계 확인',
    false,
  );
  assert.ok(short.text.split('\n').length <= 5);
  assert.match(short.text, /2026-12-17/);
  const calls: unknown[] = [];
  const sdk = {
    init: () => {},
    isInitialized: () => true,
    Share: { sendDefault: (args: unknown) => calls.push(args) },
  };
  sendHandoff(sdk, short.kakao);
  assert.deepEqual(calls, [
    {
      objectType: 'text',
      text: short.kakao,
      buttonTitle: '내 근무시간으로 보기',
      link: { webUrl: teamUrl, mobileWebUrl: teamUrl },
    },
  ]);
  assert.throws(() => sendHandoff(sdk, 'x'.repeat(201)));
  assert.equal(calls.length, 1);
});
