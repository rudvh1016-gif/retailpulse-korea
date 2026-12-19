import { formatChangeRate, formatCountChange } from './change-rate';
import { kstDayOf, kstNowIsoOf, shiftKstDay } from './kst';
import { integrationDay, launchDay } from './t2-integration';

export const scopes = ['all', 'T1', 'T2'] as const;
export type CloseScope = (typeof scopes)[number];
export type Building = Exclude<CloseScope, 'all'>;
type Count = number | null;
export type Flights = { total: number; countries: Record<string, number> | null; east: Count; west: Count };
export type Pair<T> = Record<Building, T | null>;
export type CloseDay = { day: string; flights: Pair<Flights> | null };
export type Brief = { day: string; waiting: boolean; days: CloseDay[] };
export type Forecast = { day: string; days: Pair<number[]>[] };
export const countries = {
  US: '미국',
  CN: '중국',
  JP: '일본',
  VN: '베트남',
  TW: '대만',
  TH: '태국',
  HK: '홍콩',
  SG: '싱가포르',
  AU: '호주',
  CA: '캐나다',
  PH: '필리핀',
  MY: '말레이시아',
};
export const bands = [0, 6, 9, 11, 16, 21, 24];
export const count = (n: number) => n.toLocaleString('ko-KR');
export const shortDate = (day: string) => Number(day.slice(5, 7)) + '/' + day.slice(-2);
export const longDate = (day: string) =>
  Number(day.slice(5, 7)) +
  '월 ' +
  Number(day.slice(-2)) +
  '일(' +
  '일월화수목금토'[new Date(day + 'T00:00:00Z').getUTCDay()] +
  ')';
export function closeClock(iso: string) {
  const today = kstDayOf(iso),
    day = shiftKstDay(today, -1);
  const waiting = Number(kstNowIsoOf(iso).slice(11, 13)) < 3;
  const next = Date.parse((waiting ? today : shiftKstDay(today, 1)) + (waiting ? 'T03' : 'T00') + ':00:00+09:00');
  return { day, waiting, next, keys: [day, shiftKstDay(day, -1), shiftKstDay(day, -7)] };
}
export type Line = { label: string; now: Count; prior: Count; week: Count };
export function change(now: Count, base: Count) {
  const value = now === null || base === null ? null : now - base;
  const tone = value === null ? 'missing' : value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  const verb = value === null ? '집계 중' : value > 0 ? '증가' : value < 0 ? '감소' : '변동 없음';
  const signed = value === null ? '집계 중' : formatCountChange(value, count, true);
  // Counts are always comparable for measured zeroes. Avoid a misleading rate on a tiny base.
  const pct = value !== null && base !== null && base >= 5 ? formatChangeRate((value * 100) / base) : null;
  return { value, tone, verb, signed, pct };
}
function line<T>(label: string, days: (Pair<T> | null)[], scope: CloseScope, read: (value: T) => Count): Line {
  const [now = null, prior = null, week = null] = days.map((pair) => {
    const get = (key: Building) => (pair?.[key] == null ? null : read(pair[key]));
    if (scope !== 'all') return get(scope);
    const a = get('T1'),
      b = get('T2');
    return a === null || b === null ? null : a + b;
  });
  return { label, now, prior, week };
}
export function flightLines(brief: Brief, scope: CloseScope) {
  const series = brief.days.map((d) => d.flights);
  const total = (key: CloseScope) => line(key === 'all' ? '전체' : key, series, key, (v) => v.total);
  const routes = Object.entries(countries).map(([id, name]) =>
    line(name, series, scope, (v) => v.countries?.[id] ?? null),
  );
  const sorted = routes.filter((x) => x.now || x.prior || x.week).sort((a, b) => (b.now ?? 0) - (a.now ?? 0));
  const moves = sorted
    .filter((x) => x.now !== null && x.prior !== null && x.now !== x.prior)
    .sort((a, b) => Math.abs(b.now! - b.prior!) - Math.abs(a.now! - a.prior!));
  const plus = moves.find((x) => x.now! > x.prior!),
    minus = moves.find((x) => x.now! < x.prior!);
  const main = [...new Set([...sorted.slice(0, 3), routes[0], plus, minus])].filter(
    (x): x is Line => !!x && sorted.includes(x),
  );
  const gates = (key: Building) => [
    line('동편과 중앙', series, key, (v) => v.east),
    line('서편과 중앙', series, key, (v) => v.west),
  ];
  const keys: Building[] = scope === 'all' ? ['T1', 'T2'] : [scope];
  const areas = keys.map((key) => ({ key, rows: gates(key) }));
  const totals = keys.map(total);
  const result = total(scope);
  const complete = [...totals, ...routes, ...areas.flatMap((x) => x.rows)].every(
    (x) => x.now !== null && x.prior !== null && x.week !== null,
  );
  return { result, totals, routes: main, areas, plus, minus, complete };
}
// The home notice compares the whole day. Never sum the two overlapping gate zones.
export function closeHeadline({ result, totals, areas }: ReturnType<typeof flightLines>) {
  const movement = (row: Line) => {
    const { value, tone, verb } = change(row.now, row.prior);
    if (value === null) return null;
    return { text: value === 0 ? verb : count(Math.abs(value)) + '편 ' + verb, tone };
  };
  const title = movement(result);
  const rows = totals.length === 2 ? totals : areas[0].rows;
  const details = rows.flatMap((row) => {
    const detail = movement(row);
    return detail ? [{ label: row.label, ...detail }] : [];
  });
  return { title, details: title && details.length === 2 ? details : [] };
}

export function forecastLines(forecast: Forecast, scope: CloseScope) {
  const series = forecast.days;
  const hour = (v: number) => String(v).padStart(2, '0');
  return [
    line('하루 합계', series, scope, (v) => v.reduce((a, b) => a + b, 0)),
    ...bands
      .slice(1)
      .map((end, i) => line(hour(bands[i]) + '–' + hour(end) + '시', series, scope, (v) => v[i] ?? null)),
  ];
}
export type Phrase = { text: string; tone?: ReturnType<typeof change>['tone'] };
type Sentence = Phrase[];
const plain = (text: string): Phrase => ({ text });
type Movement = ReturnType<typeof change>;

// Only complete rows enter the report. In prose the exact count is clearer than a rounded +0%.
function amount(move: Movement, unit: string, rate: boolean): Phrase {
  const percent = rate && move.pct && !move.pct.endsWith(' 0%') && move.pct !== '+0%' ? '(' + move.pct + ')' : '';
  return { text: count(Math.abs(move.value!)) + unit + percent, tone: move.tone };
}

function compareBoth(row: Line, unit = '편', gate = false): Sentence {
  const week = change(row.now, row.week);
  const prior = change(row.now, row.prior);
  if (week.value === prior.value) {
    if (!week.value) return [plain('전주 동요일 및 전일과 같았습니다.')];
    return [plain('전주 동요일과 전일보다 각각 '), amount(prior, unit, true), plain(' ' + prior.verb + '했습니다.')];
  }
  const [first, last] = gate ? [prior, week] : [week, prior];
  const [a, b] = gate ? ['전일', '전주 동요일'] : ['전주 동요일', '전일'];
  const parts: Sentence = [];
  if (first.value === 0) parts.push(plain(a + '과 같았고, '));
  else {
    parts.push(plain(a + '보다 '), amount(first, unit, true));
    parts.push(plain(first.tone === last.tone ? ', ' : ' ' + first.verb + '했고, '));
  }
  if (last.value === 0) parts.push(plain(b + '과 같았습니다.'));
  else parts.push(plain(b + '보다 '), amount(last, unit, !gate), plain(' ' + last.verb + '했습니다.'));
  return parts;
}

const t2ReviewEnd = '2027-12-17';
function gateReport(
  day: string,
  scope: CloseScope,
  { key, rows: [east, west] }: ReturnType<typeof flightLines>['areas'][number],
): Sentence {
  const track = key === 'T2' && day >= launchDay && day < t2ReviewEnd;
  const prefix = track ? '대한항공과 아시아나항공 통합 후 T2 ' : scope === 'all' ? key + ' ' : '';
  const gate: Sentence = [plain(prefix + '탑승구 배정\n')];
  const a = change(east.now, east.prior);
  const b = change(west.now, west.prior);
  if (a.value === 0 && b.value === 0 && east.now === east.week && west.now === west.week)
    return [...gate, plain('동편·중앙과 서편·중앙 모두 전주 동요일 및 전일과 같았습니다.')];
  gate.push(plain('동편·중앙은 '), ...compareBoth(east, '편', true));
  gate.push(plain('\n서편·중앙은 '), ...compareBoth(west, '편', true));
  // The shared centre cancels when comparing changes, but the zone totals must never be added.
  if ((track || (key === 'T1' && a.tone === 'up')) && a.tone === b.tone && a.value && b.value && a.value !== b.value) {
    gate.push(
      plain(Math.abs(a.value) > Math.abs(b.value) ? '\n전일 대비 동편이 서편보다 ' : '\n전일 대비 서편이 동편보다 '),
      { text: count(Math.abs(a.value - b.value)) + '편', tone: a.tone },
      plain(' 더 ' + a.verb + '했습니다.'),
    );
  }
  return gate;
}

export function reportFor(brief: Brief, scope: CloseScope, forecast?: Forecast | null): Sentence[] {
  const { result, totals, areas, routes, plus, minus, complete } = flightLines(brief, scope);
  if (!complete || !result.now) return [];
  const place = scope === 'all' ? '인천공항 전체' : '인천공항 ' + scope;
  const text: Sentence[] = [
    [plain(longDate(brief.day) + ' ' + place + ' 출발편 동향 보고')],
    [plain('하루 출발편은 ' + count(result.now) + '편으로 '), ...compareBoth(result)],
  ];
  if (scope === 'all') {
    text.push(totals.flatMap((r, i) => [
      plain((i ? '\nT2는 ' : 'T1은 ') + count(r.now!) + '편으로 '), ...compareBoth(r),
    ]));
  }
  if (forecast?.day === brief.day) {
    const pax = forecastLines(forecast, scope)[0];
    if (pax.now !== null && pax.prior !== null && pax.week !== null)
      text.push([plain('환승을 제외한 출국 예상 여객은 ' + count(pax.now) + '명으로 '), ...compareBoth(pax, '명')]);
  }
  for (const area of areas) text.push(gateReport(brief.day, scope, area));
  const us = routes.find((x) => x.label === '미국');
  for (const route of new Set([plus, minus, us])) {
    if (route) text.push([plain(route.label + '행은 ' + count(route.now!) + '편으로 '), ...compareBoth(route)]);
  }
  const notice = integrationDay(brief.day, Date.parse(brief.day + 'T12:00:00+09:00'), scope);
  if (notice && !notice.preview)
    text.push([plain('T2 탑승수속 위치 변경에 따른 실제 여객 동선은 별도 확인이 필요합니다.')]);
  text.push([
    plain(
      '출발 예정 시각 기준으로 결항편은 제외하고 공동운항편은 한 번만 집계했습니다.\n' +
        (scope === 'T2' ? '' : 'T1 출발편은 탑승동을 포함하며, 탑승구는 본관만 비교했습니다.\n') +
        '중앙 탑승구는 두 구역에 모두 포함됩니다.',
    ),
  ]);
  return text;
}
