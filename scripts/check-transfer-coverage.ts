/** Read-only handoff for transfer monitors. No GitHub, airport or D1 credentials. */
import { pathToFileURL } from 'node:url';
import { transferServiceDate } from '../lib/transfer-forecast';
import { missingTransferTerminals } from '../lib/transfer-collection';

export function transferCoverage(date: string, now: Date, summary: unknown) {
  const result = (status: string, missing: string[] | null = null) => ({
    serviceDate: date, status, missing, notify: false, dispatch: false,
  });
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10) !== date) return result('INVALID_DATE');
  if (date > transferServiceDate(now)) return result('NOT_DUE');

  // An empty or stale public response is never proof either of coverage or of a provider gap.
  const data = summary as {serviceDateKst?: string, readStatus?: {status?: string}, airport?: {
    transferForecast?: {terminal: string, serviceDate: string, expectedTransferPassengers: number}[]
  }} | null;
  const rows = data?.airport?.transferForecast;
  if (!data || data.serviceDateKst !== date || data.readStatus?.status !== 'COMPLETE' ||
      !Array.isArray(rows) || rows.some(r => r?.serviceDate !== date || !['T1','T2'].includes(r.terminal) ||
        !Number.isSafeInteger(r.expectedTransferPassengers) || r.expectedTransferPassengers < 0) ||
      new Set(rows.map(r => r.terminal)).size !== rows.length) return result('UNVERIFIED');
  const missing = missingTransferTerminals(rows);
  if (!missing.length) return result('COMPLETE', []);
  // The last tagged window closes at 19:22 KST on D-1. Allow cache propagation.
  const graceEnd = Date.parse(date + 'T00:00:00+09:00') - 4.5 * 3600000;
  return result(+now < graceEnd ? 'AWAITING_COLLECTION' : 'REVIEW_IN_ACTIONS', missing);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const now = new Date();
  const date = process.argv[2] ?? transferServiceDate(now);
  let verdict = transferCoverage(date, now, null);
  if (verdict.status === 'UNVERIFIED') {
    try {
      const response = await fetch('https://koretaildata.com/api/live/summary?date=' + date, {
        signal: AbortSignal.timeout(15000), redirect: 'error',
      });
      if (response.ok) verdict = transferCoverage(date, now, await response.json());
    } catch { /* Keep UNVERIFIED. Network failure is not a missing forecast. */ }
  }
  console.log(JSON.stringify(verdict));
  if (['UNVERIFIED','INVALID_DATE','REVIEW_IN_ACTIONS'].includes(verdict.status)) process.exitCode = 1;
}
