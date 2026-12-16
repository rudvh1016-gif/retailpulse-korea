import { buildShiftBriefing, flightRows, shiftWindow, type ShiftBriefingInput } from './shift-briefing';
import { boardingAreaOf, gateSideOf, type GateSide } from './airport-sides';
import { destinationOf } from './airport-destinations';
import type { LiveSummary } from '../app/live-signals';

export type Zone = 'ALL' | 'EAST' | 'WEST' | 'CENTER' | 'EAST+' | 'WEST+';
export type Point = { at: number; side: GateSide | 'CONCOURSE'; country: string | null };
export type Span = { start: number; end: number };
export const zones = {
  ALL: '전체',
  EAST: '동편',
  WEST: '서편',
  CENTER: '중앙',
  'EAST+': '동편+중앙',
  'WEST+': '서편+중앙',
  UNVERIFIED: '위치 미확인',
  CONCOURSE: '탑승동',
};
export const clock = (minute: number) =>
  [Math.floor(minute / 60), minute % 60].map((n) => String(n).padStart(2, '0')).join(':');
export const interval = ({ start, end }: Span) => clock(start) + '–' + clock(end);
export const minuteAt = (day: string, iso: string) =>
  Math.floor((Date.parse(iso) - Date.parse(day + 'T00:00:00+09:00')) / 60000);
export function inZone(row: Point, zone: keyof typeof zones) {
  return (
    zone === 'ALL' ||
    row.side === zone ||
    (zone.endsWith('+') && (row.side === 'CENTER' || row.side === zone.slice(0, -1)))
  );
}
export function shiftFacts(input: ShiftBriefingInput, zone: Zone) {
  const { day, terminal, flights } = input;
  const win = shiftWindow(day, input.hours);
  const missing = { area: null, all: null, win };
  if (
    !win ||
    win.crossesMidnight ||
    !flights ||
    flights.terminalFallbacks?.[terminal] ||
    (terminal === 'T1' && flights.terminalFallbacks?.CONCOURSE)
  )
    return missing;
  const { current } = buildShiftBriefing({ ...input, history: null, side: null });
  if (current.status !== 'READY') return missing;
  const all: Point[] = [];
  for (const row of flightRows(flights, day) ?? []) {
    const building = boardingAreaOf(row),
      at = minuteAt(day, String(row.scheduledAt));
    if (
      at < win.startMin ||
      at >= win.endMin ||
      !(building === terminal || (terminal === 'T1' && building === 'CONCOURSE'))
    )
      continue;
    all.push({
      at,
      side: building === 'CONCOURSE' ? 'CONCOURSE' : gateSideOf(terminal, row.gate),
      country: destinationOf(typeof row.airportCode === 'string' ? row.airportCode : null)?.country ?? null,
    });
  }
  if (all.length !== current.total) return missing;
  return {
    all,
    win,
    area: zone !== 'ALL' && all.some((x) => x.side === 'UNVERIFIED') ? null : all.filter((x) => inZone(x, zone)),
  };
}
export type Facts = ReturnType<typeof shiftFacts>;
export function hourBands(points: Point[], start: number, end: number) {
  const bands = [];
  while (start < end) {
    const to = Math.min(end, (Math.floor(start / 60) + 1) * 60);
    bands.push({ start, end: to, rows: points.filter((r) => r.at >= start && r.at < to) });
    start = to;
  }
  return bands;
}
export function peakOf(bands: ReturnType<typeof hourBands>) {
  const peak = Math.max(...bands.map((b) => b.rows.length));
  return peak > 0 ? bands.filter((b) => b.rows.length === peak) : [];
}
export function compareBands(bands: ReturnType<typeof hourBands>, zone: Zone, now: number) {
  const choices = [];
  for (let i = 1; i < bands.length; i++) {
    const left = bands[i - 1],
      right = bands[i];
    if (
      right.start < now ||
      right.end > 1440 ||
      left.end !== right.start ||
      left.end - left.start !== right.end - right.start ||
      [...left.rows, ...right.rows].some((p) => p.side === 'UNVERIFIED')
    )
      continue;
    const rows = (Object.keys(zones) as (keyof typeof zones)[]).map((key) => {
      const a = left.rows.filter((r) => inZone(r, key)).length,
        b = right.rows.filter((r) => inZone(r, key)).length;
      return { key, a, b, delta: b - a, rate: a ? Math.round(((b - a) * 100) / a) : null };
    });
    const delta = rows.find((r) => r.key === zone)!.delta,
      total = rows[0].delta;
    if (!delta && !total) continue;
    const priority = delta * total < 0 ? 3 : !total && delta ? 2 : delta ? 1 : 0;
    choices.push({ left, right, rows, delta, priority });
  }
  return (
    choices.sort(
      (a, b) => b.priority - a.priority || Math.abs(b.delta) - Math.abs(a.delta) || a.right.start - b.right.start,
    )[0] ?? null
  );
}
export function hourlyForecast(
  day: string,
  terminal: 'T1' | 'T2',
  summary: LiveSummary | null | undefined,
  now: string,
) {
  const map = new Map<number, number>(),
    api = summary?.airport;
  const stamp = api?.passengerForecastRetrievedAtByTerminal?.[terminal];
  const age = Date.parse(now) - Date.parse(stamp ?? '');
  if (
    !api ||
    summary?.clientRefresh ||
    summary?.serviceDateKst !== day ||
    api.serviceDateKst !== day ||
    api.forecastCoverage?.byTerminal?.[terminal] !== 'COMPLETE' ||
    !(age >= 0 && age <= 30 * 3600000)
  )
    return map;
  for (const band of api.passengerForecastTimelineByTerminal?.[terminal] ?? []) {
    const start = minuteAt(day, band.targetStartAt);
    if (
      start < 0 ||
      start >= 1440 ||
      start % 60 !== 0 ||
      minuteAt(day, band.targetEndAt) !== start + 60 ||
      map.has(start) ||
      !Number.isSafeInteger(band.expectedPassengers) ||
      band.expectedPassengers < 0
    )
      return new Map<number, number>();
    map.set(start, band.expectedPassengers);
  }
  return map;
}
const overlap = (a: Span, b: Span) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
export function rankWindows(
  points: Point[],
  from: number,
  to: number,
  duration: number,
  forecasts = new Map<number, number>(),
  avoid: Span[] = [],
) {
  if (!Number.isSafeInteger(duration) || duration < 1 || to > 1440) return [];
  const windows = [];
  const minutes = points.map((x) => x.at).sort((a, b) => a - b);
  let l = 0,
    r = 0;
  for (let start = Math.ceil(from / 5) * 5; start + duration <= to; start += 5) {
    const end = start + duration;
    while (l < minutes.length && minutes[l] < start) l++;
    while (r < minutes.length && minutes[r] < end) r++;
    const hours = [];
    for (let h = Math.floor(start / 60) * 60; h < end; h += 60)
      hours.push({ at: h, count: forecasts.get(h), minutes: overlap({ start, end }, { start: h, end: h + 60 }) });
    const weight = hours.every((h) => h.count !== undefined)
      ? hours.reduce((s, h) => s + h.count! * h.minutes, 0)
      : null;
    windows.push({
      start,
      end,
      count: r - l,
      hours,
      weight,
      conflict: avoid.reduce((s, x) => s + overlap(x, { start, end }), 0),
    });
  }
  const incomplete = new Set(windows.filter((w) => w.weight === null).map((w) => w.count));
  windows.sort(
    (a, b) =>
      a.count - b.count ||
      (incomplete.has(a.count) ? 0 : a.weight! - b.weight!) ||
      a.conflict - b.conflict ||
      a.start - b.start,
  );
  const first = windows[0],
    second = first && windows.find((w) => !overlap(first, w));
  return second ? [first, second] : windows.slice(0, 1);
}
export function counts(rows: Point[]) {
  const map: Record<string, number> = {};
  for (const { country } of rows) if (country) map[country] = (map[country] ?? 0) + 1;
  return map;
}
export const region = (code: string) =>
  /^[A-Z]{2}$/.test(code) ? (new Intl.DisplayNames(['ko'], { type: 'region' }).of(code) ?? code) : '미확인';

// For a short handoff, use the exact rolling bands already on screen, including
// minutes after this shift. A pure side must never inherit the central gates.
export function rollingArea(
  input: ShiftBriefingInput,
  zone: Zone,
  window: import('./shift-window').ShiftWindowResult | null,
) {
  if (!window || (zone !== 'EAST' && zone !== 'WEST')) return undefined;
  if (
    window.day !== input.day ||
    window.terminal !== input.terminal ||
    window.side !== zone ||
    window.retrievedAt !== input.flights?.retrievedAt
  )
    return null;
  const counts: number[] = [];
  for (const band of [window.current, window.next]) {
    if (!band) continue;
    const start = minuteAt(input.day, band.startAt),
      end = minuteAt(input.day, band.endAt);
    if (start < 0 || end > 1440 || end - start !== 60) return null;
    const result = shiftFacts({ ...input, hours: { open: clock(start), close: clock(end % 1440) } }, zone);
    if (!result.area || result.all?.length !== band.total) return null;
    counts.push(result.area.length);
  }
  return zones[zone] + '만 ' + counts.map((n) => n + '편').join(' → ');
}
