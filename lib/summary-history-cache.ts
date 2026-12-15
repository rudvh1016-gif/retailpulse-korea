import { shiftKstDay } from './kst';
import type { MtdScope } from './airport-mtd';
import type { ReadRow } from './d1-read-batch';

type PastTotals = Record<string, Record<MtdScope, number>>;
type History = { flights?: ReadRow[]; totals?: PastTotals };
export type SummaryCache = Pick<Cache, 'match' | 'put'>;

export function regionalCache() {
  return (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)?.default;
}

// Only completed comparisons, never the selected day's flights, forecast,
// source health or congestion. No D1 writes. Cache eviction is a normal miss.
const lifetime = 3600;

function usableFlights(rows: ReadRow[] | undefined, date: string) {
  if (!Array.isArray(rows) || rows.length < 4 || rows.length > 32) return false;
  const days = [shiftKstDay(date, -7), shiftKstDay(date, -28)];
  if (!rows.every(row => row && days.includes(String(row.baselineDate)) &&
    (row.terminal === null || typeof row.terminal === 'string') &&
    Number.isSafeInteger(row.flights) && Number(row.flights) > 0)) return false;
  // The airport-wide total includes concourse and unassigned flights too.
  // Keep every SQL group intact, including null, without assigning it to T1/T2.
  return days.every(day => {
    const groups = rows.filter(row => row.baselineDate === day);
    const keys = new Set(groups.map(row => row.terminal));
    return keys.size === groups.length && keys.has('T1') && keys.has('T2') &&
      groups.reduce((sum, row) => sum + Number(row.flights), 0) < 2001;
  });
}

function usableTotals(totals: PastTotals | undefined, dates: string[]) {
  return totals && dates.length > 0 && Object.keys(totals).length === dates.length && dates.every(date => {
    const total = totals[date];
    return total && [total.all, total.T1, total.T2].every(n => Number.isFinite(n) && n >= 0)
      && total.all === total.T1 + total.T2;
  });
}

export function historyCache(cache: SummaryCache, origin: string, today: string, date: string, dates: string[], now: number) {
  // Midnight KST invalidates even a still-fresh regional copy. A selected
  // historical day also gets a distinct key, independent of picker month.
  const key = new Request(new URL(`/__summary-history-v1/${today}/${date}`, origin));
  function validated(value: History): History {
    return {
      flights: usableFlights(value.flights, date) ? value.flights : undefined,
      totals: usableTotals(value.totals, dates) ? value.totals : undefined,
    };
  }
  return {
    async read(): Promise<History> {
      try {
        const hit = await cache.match(key);
        if (!hit?.ok) return {};
        const entry = await hit.json() as History & { at: number; day: string; date: string };
        if (entry.day === today && entry.date === date && entry.at <= now && now - entry.at < lifetime * 1000) {
          return validated(entry);
        }
      } catch { /* A missing or invalid copy must never blank the summary. */ }
      return {};
    },
    async write(value: History) {
      try {
        const clean = validated(value);
        if (!clean.flights && !clean.totals) return;
        await cache.put(key, Response.json({ day: today, date, at: now, ...clean },
          { headers: { 'cache-control': 'public, max-age=' + lifetime } }));
      } catch { /* Regional cache unavailable. The D1 response is still valid. */ }
    },
  };
}
