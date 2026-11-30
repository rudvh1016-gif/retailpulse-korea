import {kstDayOf, shiftKstDay} from './kst';

/** Exact selected-date official transfer-security forecast; missing is never zero. */
export function transferForecastTotal(date: string, terminal: 'all' | 'T1' | 'T2',
  rows: {terminal: string; serviceDate: string; expectedTransferPassengers: number}[] = []) {
  const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  const scopes = terminal === 'all' ? ['T1','T2'] : [terminal];
  const selected = rows.filter(r => r.serviceDate === date && scopes.includes(r.terminal));
  if (selected.length !== scopes.length || scopes.some(t => selected.filter(r => r.terminal === t).length !== 1)
    || selected.some(r => !valid(r.expectedTransferPassengers))) return null;
  const transfer = selected.reduce((sum,r) => sum + r.expectedTransferPassengers,0);
  return valid(transfer) ? transfer : null;
}

/** Presentation-only arithmetic, never an official or deduplicated passenger total. */
export function passengerReferenceSum(hall: number | null | undefined, coverage: string | undefined,
  date: string, terminal: 'all' | 'T1' | 'T2',
  rows: {terminal: string; serviceDate: string; expectedTransferPassengers: number}[] = []) {
  if (typeof hall !== 'number' || !Number.isSafeInteger(hall) || hall < 0 || coverage !== 'COMPLETE') return null;
  const transfer = transferForecastTotal(date, terminal, rows);
  if (transfer === null || !Number.isSafeInteger(hall + transfer)) return null;
  return {hall, transfer, total: hall + transfer};
}

/** The airport publishes the next KST day's transfer forecast at 17:00 KST.
 * A verified count (including zero) wins over the publication schedule.
 */
export function tomorrowTransferStatus(day: string, now: number, count: number | null, summarySettled: boolean) {
  if (count !== null || !summarySettled || !Number.isFinite(now)) return null;
  const today = kstDayOf(new Date(now).toISOString());
  if (day !== shiftKstDay(today, 1)) return null;
  return now < Date.parse(`${today}T17:00:00+09:00`) ? 'scheduled' : 'missing';
}
