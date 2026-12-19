import { formatChangeRate, formatCountChange } from './change-rate';
import { kstDayOf, kstNowIsoOf, shiftKstDay } from './kst';
import { integrationDay } from './t2-integration';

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
export type CloseArtwork = 'routes' | 'gates' | 'passengers';
export type Phrase = { text: string; tone?: ReturnType<typeof change>['tone']; art?: CloseArtwork };
type Sentence = Phrase[];
const plain = (text: string, art?: CloseArtwork): Phrase => (art ? { text, art } : { text });
function comparison(row: Line, base: 'prior' | 'week', suffix: string, unit = '편', rate = true): Phrase {
  const { value, verb, tone, pct } = change(row.now, row[base]);
  if (value === null) return { text: '집계 중', tone };
  if (!value) return { text: '동일' + suffix, tone };
  return {
    text: count(Math.abs(value)) + unit + (rate && pct ? '(' + pct + ')' : '') + ' ' + verb + suffix,
    tone,
  };
}
function compareBoth(row: Line, unit = '편'): Sentence {
  const a = change(row.now, row.week),
    b = change(row.now, row.prior);
  if (a.value === 0 && b.value === 0) return [plain('전주 동요일 및 전일과 동일했습니다.')];
  if (a.tone === b.tone && a.value && b.value) {
    const first = { tone: a.tone, text: count(Math.abs(a.value)) + unit + (a.pct ? '(' + a.pct + ')' : '') };
    return [plain('전주 동요일 대비 '), first, plain(', 전일 대비 '), comparison(row, 'prior', '했습니다.', unit)];
  }
  return [
    plain(a.value === 0 ? '전주 동요일과 ' : '전주 동요일 대비 '),
    comparison(row, 'week', '했으며', unit),
    plain(b.value === 0 ? ', 전일과 ' : ', 전일 대비 '),
    comparison(row, 'prior', '했습니다.', unit),
  ];
}
export function reportFor(brief: Brief, scope: CloseScope, forecast?: Forecast | null): Sentence[] {
  const { result, totals, areas, routes, plus, minus, complete } = flightLines(brief, scope);
  if (!complete || !result.now) return [];
  const place = scope === 'all' ? '인천공항 전체' : '인천공항 ' + scope;
  const text: Sentence[] = [
    [plain(longDate(brief.day) + ' ' + place + ' 출발편 동향 보고')],
    [plain('하루 출발편은 총 ' + count(result.now) + '편으로 ', 'routes'), ...compareBoth(result)],
  ];
  if (scope === 'all')
    text.push(
      totals.flatMap((r, i) => [
        plain(
          (i ? ', ' : '') +
            r.label +
            (i ? '는 ' : '은 ') +
            r.now +
            '편으로 ' +
            (r.now === r.prior ? '전일과 ' : '전일보다 '),
        ),
        comparison(r, 'prior', i ? '했습니다.' : '했고', '편', false),
      ]),
    );
  if (plus || minus) {
    const key = plus ?? minus!;
    const route = [plain(key.label + '행은 총 ' + key.now + '편으로 '), ...compareBoth(key)];
    if (plus && minus)
      route.push(plain(' ' + minus.label + '행은 총 ' + minus.now + '편으로 '), ...compareBoth(minus));
    text.push(route);
  }
  const us = routes.find((x) => x.label === '미국');
  if (us && us !== plus && us !== minus) text.push([plain('미국행은 ' + us.now + '편으로 '), ...compareBoth(us)]);
  for (const {
    key,
    rows: [east, west],
  } of areas) {
    const diff = east.now! - east.prior! - (west.now! - west.prior!);
    const gate: Sentence = [
      plain(
        (scope === 'all' ? key + ' ' : '') + '탑승구 배정은 전일 대비 동편과 중앙이 ',
        key === areas[0].key ? 'gates' : undefined,
      ),
    ];
    if (diff !== 0 && east.now! > east.prior! && west.now! > west.prior!) {
      const amount = (row: Line): Phrase => {
        const c = change(row.now, row.prior);
        return { tone: c.tone, text: count(c.value!) + '편' + (c.pct ? '(' + c.pct + ')' : '') };
      };
      gate.push(
        amount(east),
        plain(', 서편과 중앙이 '),
        amount(west),
        plain(' 늘어 ' + (diff > 0 ? '동편' : '서편') + '의 증가분이 '),
        { text: Math.abs(diff) + '편', tone: 'up' },
        plain(' 더 많았습니다.'),
      );
    } else
      gate.push(
        comparison(east, 'prior', '했고'),
        plain(', 서편과 중앙은 '),
        comparison(west, 'prior', '했습니다.'),
      );
    gate.push(
      plain(' 전주 동요일과 비교하면 동편과 중앙은 '),
      comparison(east, 'week', '했고', '편', false),
      plain(', 서편과 중앙은 '),
      comparison(west, 'week', '했습니다.', '편', false),
    );
    text.push(gate);
  }
  if (forecast?.day === brief.day) {
    const pax = forecastLines(forecast, scope)[0];
    if (pax.now !== null && pax.prior !== null && pax.week !== null)
      text.push([
        plain('환승을 제외한 출국 예상 여객은 ' + count(pax.now) + '명으로 ', 'passengers'),
        ...compareBoth(pax, '명'),
      ]);
  }
  const notice = integrationDay(brief.day, Date.parse(brief.day + 'T12:00:00+09:00'), scope);
  if (notice && !notice.preview)
    text.push([
      plain(
        '대한항공과 아시아나항공 통합으로 T2 탑승수속 위치가 바뀌었습니다. 실제 여객 동선 변화는 추가 확인이 필요합니다.',
      ),
    ]);
  text.push([
    plain(
      '출발 예정시각 기준으로 결항은 제외하고 공동운항은 한 편으로 집계했습니다. ' +
        (scope === 'T2' ? '' : 'T1은 탑승동을 포함하며 탑승구 비교는 본관 기준입니다. ') +
        '중앙 탑승구는 양쪽에 포함됩니다.',
    ),
  ]);
  return text;
}
