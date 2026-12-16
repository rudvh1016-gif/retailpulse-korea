import { historicalCount, shiftWindow, type ShiftBriefingInput } from './shift-briefing';
import { shiftKstDay } from './kst';
import { counts, hourBands, interval, peakOf, region, zones, type Point, type Zone } from './seller-shift';
import type { DailyObservation } from './holiday-period-comparison.mjs';
export type ClosingData = ShiftBriefingInput & {
  area: Point[] | null;
  all: Point[] | null;
  zone: Zone;
  today: string;
  countryDays?: DailyObservation[];
};
export type Period = '일' | '주' | '월';
export const fields = [
  '날짜',
  '기간',
  '터미널',
  '구역',
  '출발 편수',
  '목적지',
  '목적지 편수·비중',
  '집중 시간',
  '비교 기간·증감',
  '일평균',
] as const;
export type Template = {
  name: string;
  body: string;
  id: string;
  period: Period;
  country: string;
  previous: boolean;
};
export function sample(period: Period): Template {
  return {
    name: period + ' 마감',
    id: '',
    period,
    previous: false,
    country: 'JP',
    body:
      '[기간] [터미널] 출발 예정 [전체·출발 편수]\n[구역] [구역·출발 편수] 중 [목적지] [구역·목적지 편수·비중]\n' +
      (period === '일' ? '출발편 집중 [구역·집중 시간]' : '일평균 [전체·일평균]'),
  };
}
function periodStart(date: string, p: Period) {
  return p === '일'
    ? date
    : p === '월'
      ? date.slice(0, 8) + '01'
      : shiftKstDay(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7));
}
function periodEnd(date: string, p: Period) {
  const next = shiftKstDay(date.slice(0, 8) + '01', 32);
  return p === '일'
    ? date
    : p === '주'
      ? shiftKstDay(periodStart(date, p), 6)
      : shiftKstDay(periodStart(next, '월'), -1);
}
export function closingText(data: ClosingData, t: Template) {
  const { day, terminal, zone, history, all, area, today } = data;
  const p = t.period,
    country = t.country;
  const limit = t.previous ? shiftKstDay(periodStart(day, p), -1) : day;
  const start = periodStart(limit, p);
  const end = t.previous ? limit : day;
  const priorEnd = shiftKstDay(start, -1),
    priorStart = periodStart(priorEnd, p);
  const draft = end >= today || end !== periodEnd(start, p);
  const missing = '확인 필요';
  const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const win = shiftWindow(day, data.hours)!;
  function stats(from: string, to: string, local: boolean) {
    let n = 0,
      c: number | null = 0;
    const hours = Array.from({ length: 24 }, () => 0);
    for (let d = from; d <= to; d = shiftKstDay(d, 1)) {
      const rows = d === day ? (local ? area : all) : null;
      if (rows) {
        n += rows.length;
        if (rows.some((r) => !r.country)) c = null;
        else if (c !== null) c += counts(rows)[country] ?? 0;
        for (const row of rows) hours[Math.floor(row.at / 60)]++;
      } else {
        if (d >= today || (local && zone !== 'ALL')) return null;
        const candidates = history?.map((h) => h[terminal]).filter((x) => x.day === d);
        if (candidates?.length !== 1) return null;
        const row = candidates[0],
          value = historicalCount(row, d, win);
        if (value === null) return null;
        n += value;
        const countries = data.countryDays?.filter(
          (x) =>
            x.date === d &&
            x.country === country &&
            x.scope === terminal &&
            x.complete &&
            x.metric === 'departure_flights',
        );
        const v = countries?.length === 1 ? countries[0].value : null;
        if (!win.wholeDay || v === null || !Number.isSafeInteger(v) || v < 0 || v > value) c = null;
        else if (c !== null) c += v;
        row.hours.forEach((num, i) => {
          if (i * 60 >= win.startMin && (i + 1) * 60 <= win.endMin) hours[i] += num;
        });
      }
    }
    let peak = missing;
    if (from === day && to === day && (local ? area : all)) {
      const bands = peakOf(hourBands((local ? area : all)!, win.startMin, win.endMin));
      if (bands.length) peak = bands.map(interval).join(', ');
    } else if (win.startMin % 60 === 0 && win.endMin % 60 === 0 && Math.max(...hours) > 0)
      peak = hours.flatMap((v, h) => (v === Math.max(...hours) ? [h + '시대'] : [])).join(', ');
    return { n, c, peak };
  }
  const cache = new Map<string, ReturnType<typeof stats>>();
  const values = (local: boolean, prior = false) => {
    const k = String(local) + prior;
    if (!cache.has(k)) cache.set(k, stats(prior ? priorStart : start, prior ? priorEnd : end, local));
    return cache.get(k);
  };
  const text = t.body.replace(/\[(?:(전체|구역)·)?([^\]\n]+)\]/g, (literal, scope, label) => {
    if (!fields.includes(label) || (!scope && fields.indexOf(label) >= 4 && label !== '목적지')) return literal;
    const local = scope === '구역';
    switch (label) {
      case '날짜':
        return end;
      case '기간':
        return start === end ? start : start + '–' + end + (draft ? ' 누계' : '');
      case '터미널':
        return terminal + ' 전체' + (terminal === 'T1' ? '(탑승동 포함)' : '');
      case '구역':
        return terminal + ' ' + zones[zone];
      case '목적지':
        return region(country) + '행';
    }
    const curr = values(local);
    if (!curr) return missing;
    switch (label) {
      case '출발 편수':
        return curr.n + '편';
      case '일평균':
        return Math.round(curr.n / days(start, end)) + '편';
      case '목적지 편수·비중':
        return curr.c !== null && curr.n > 0
          ? curr.c + '편(' + Math.round((100 * curr.c) / curr.n) + '%)'
          : missing;
      case '집중 시간':
        return curr.peak;
      case '비교 기간·증감': {
        const before = values(local, true);
        if (!before || end !== periodEnd(start, p)) return missing;
        const delta = curr.n - before.n;
        return (
          priorStart +
          '–' +
          priorEnd +
          ' 대비 ' +
          (delta > 0 ? '+' : delta < 0 ? '△' : '') +
          Math.abs(delta) +
          '편'
        );
      }
      default:
        return literal;
    }
  });
  const incomplete = draft || text.includes(missing) || !values(false);
  const basis = win.wholeDay ? '하루 전체' : interval({ start: win.startMin, end: win.endMin });
  return {
    text:
      (incomplete ? '[미마감·확인용 초안] ' : '') +
      text +
      '\n인천국제공항공사 · ' +
      basis +
      ' KST · 출발 예정편 기준',
    incomplete,
  };
}
