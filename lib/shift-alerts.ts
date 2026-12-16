import { isValidKstDay, shiftKstDay, kstDayOf } from './kst';
import type { Zone } from './seller-shift';
export type AlertPlan = {
  day: string;
  terminal: 'T1' | 'T2';
  zone: Zone;
  start: number;
  end: number;
  country: string;
  when: 'evening' | 'morning';
  early: boolean;
  peak: boolean;
  destination: boolean;
  holiday: boolean;
  task: boolean;
};
export const thresholds = { history: 3, gain: 3, percent: 30, minimum: 20, points: 10, minutes: 60 };
export function due(plan: AlertPlan) {
  const midnight = Date.parse(plan.day + 'T00:00:00+09:00');
  return midnight + (plan.when === 'evening' ? -240 : plan.start - 60) * 60000;
}
export function validPlan(plan: AlertPlan) {
  return (
    !!plan &&
    Object.keys(plan).sort().join(',') ===
      'country,day,destination,early,end,holiday,peak,start,task,terminal,when,zone' &&
    isValidKstDay(plan.day) &&
    ['T1', 'T2'].includes(plan.terminal) &&
    ['ALL', 'EAST', 'WEST', 'EAST+', 'WEST+', 'CENTER'].includes(plan.zone) &&
    ['evening', 'morning'].includes(plan.when) &&
    Number.isInteger(plan.start) &&
    Number.isInteger(plan.end) &&
    plan.start >= 0 &&
    plan.end <= 1440 &&
    plan.end > plan.start &&
    (plan.when === 'evening' || (plan.start >= 60 && (plan.start >= 480 || plan.early))) &&
    /^[A-Z]{2}$/.test(plan.country) &&
    [plan.peak, plan.destination, plan.holiday, plan.task, plan.early].every((x) => typeof x === 'boolean') &&
    [plan.peak, plan.destination, plan.holiday, plan.task].some(Boolean)
  );
}
export type Snapshot = {
  day: string;
  scope: string;
  at: number;
  total: number;
  country: number | null;
  peak: number | null;
};
export type Evidence = {
  current?: Snapshot;
  previous?: Snapshot;
  history?: Snapshot[];
  holiday?: { first: string; last: string; country: string; verified: boolean; source: string };
};
export const scopeOf = (p: AlertPlan) => [p.terminal, p.zone, p.start, p.end, p.country].join('/');
export function changes(p: AlertPlan, ev: Evidence, now: number) {
  if (!validPlan(p) || now < due(p) || now >= due(p) + 15 * 60000) return [];
  const valid = (s: Snapshot | undefined, day: string): s is Snapshot =>
    !!s &&
    s.day === day &&
    s.scope === scopeOf(p) &&
    s.at <= now &&
    Number.isSafeInteger(s.total) &&
    s.total >= 0 &&
    (s.country === null || (Number.isSafeInteger(s.country) && s.country >= 0 && s.country <= s.total));
  const { current: c, previous: b, holiday: h } = ev,
    events: string[] = [];
  if (p.task) events.push('task');
  if (valid(c, p.day) && now - c.at <= 45 * 60000) {
    const pair = valid(b, p.day) && b.at < c.at && c.at - b.at <= 90 * 60000;
    const unique = (s: Snapshot) => s.peak !== null && s.peak >= p.start && s.peak < p.end && s.total > 0;
    if (p.peak && pair && unique(c) && unique(b) && Math.abs(c.peak! - b.peak!) >= thresholds.minutes)
      events.push('peak');
    if (p.destination && c.country !== null) {
      const baseline = [1, 2, 3, 4].flatMap((i) => {
        const day = shiftKstDay(p.day, -7 * i);
        const items = ev.history?.filter(
          (s) => valid(s, day) && s.country !== null && kstDayOf(new Date(s.at).toISOString()) === day,
        );
        return items?.length === 1 ? [items[0].country!] : [];
      });
      const sum = baseline.reduce((s, n) => s + n, 0);
      const gain = c.country * baseline.length - sum;
      if (
        baseline.length >= thresholds.history &&
        sum > 0 &&
        gain >= thresholds.gain * baseline.length &&
        gain * 100 >= sum * thresholds.percent
      )
        events.push('increase');
      if (
        pair &&
        b.country !== null &&
        Math.min(c.total, b.total) >= thresholds.minimum &&
        Math.abs(c.country * b.total - b.country * c.total) * 100 >= thresholds.points * b.total * c.total
      )
        events.push('mix');
    }
  }
  if (
    p.holiday &&
    h?.verified &&
    h.country === p.country &&
    h.first === p.day &&
    isValidKstDay(h.last) &&
    h.last > h.first &&
    h.source.startsWith('https://')
  )
    events.push('holiday');
  return events;
}
