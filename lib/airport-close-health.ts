import { closeClock, settledCloseDay } from './airport-close';
import { closeDayFromPayload } from './airport-close-read';

/** Inspect precisely the same three profiles the public report will read.
 * Reuse the collector's in-memory rows, including on a no-op run. */
export function airportCloseHealth(now: Date, records: ReadonlyMap<string, {payload:string}>) {
  const { day, keys, waiting } = closeClock(now.toISOString());
  if (waiting) return { day, status: 'WAITING' as const, checks: [] };
  const checks = keys.map(date => {
    const result = closeDayFromPayload(date, records.get(date)?.payload);
    const pair = result.flights ?? result.assigned?.flights;
    const T1 = pair?.T1?.total ?? null, T2 = pair?.T2?.total ?? null;
    const unverifiedGates=(pair?.T1?.unverifiedGates??0)+(pair?.T2?.unverifiedGates??0);
    const issue = result.issue ?? (!settledCloseDay(result) ? 'partial' : result.assigned ? 'assigned_only' : unverifiedGates ? 'gate_partial' : null);
    return { day: date, issue, ...(unverifiedGates?{unverifiedGates}:{}), T1, T2, excluded: result.assigned?.excluded ?? null };
  });
  const status = checks.slice(0, 2).some(check => check.T1 === null || check.T2 === null)
    ? 'UNAVAILABLE' : checks.some(check => check.issue) ? 'REDUCED' : 'READY';
  return { day, status, checks };
}
