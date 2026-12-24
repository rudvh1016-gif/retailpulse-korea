import { airportRequestBudgetAvailable } from './airport-request-budget';
import { airportPopulationChanged, classifiedTransientFailure } from './congestion-retry';
import { kstDayOf } from './kst';

type Attempt = { status:string; detail:string; finished:string; health:string; healthDetail:string };
/** The existing realtime tick only retries a completed, classified A1 fetch
 * failure. A newer success, changed health or an ambiguous write vetoes it. */
export function retryableAirportRefresh(row:Attempt|null, nowIso:string) {
  const now=Date.parse(nowIso), finished=Date.parse(row?.finished ?? '');
  if (!row || !Number.isFinite(now) || !Number.isFinite(finished) || now-finished<20*60_000
    || kstDayOf(row.finished)!==kstDayOf(nowIso) || !row.detail || row.healthDetail!==row.detail
    || /httpStatus=(401|403|406|429)\b|QUOTA|THROTTL|BLOCKED|AUTH|SCHEMA/i.test(row.detail)) return false;
  if (row.status==='NOT_YET_PUBLISHED') return row.health==='STALE'
    && row.detail.startsWith('targetDate='+kstDayOf(nowIso)+'; NOT_YET_PUBLISHED; requests ');
  return row.health==='ERROR' && row.detail.startsWith('failureStage=FETCH ')
    && (classifiedTransientFailure({...row,source:'airport_recent'}) || airportPopulationChanged(row));
}

export async function airportRefreshDue(db:Pick<D1Database,'prepare'>, nowIso:string) {
  const row=await db.prepare(`SELECT c.status,c.detail,c.finished_at AS finished,
    h.status AS health,h.detail AS healthDetail FROM collector_runs c
    JOIN source_health h ON h.source_id=c.source_id
    WHERE c.source_id='INCHEON_FLIGHT_DETAIL' ORDER BY c.started_at DESC LIMIT 1`).first<Attempt>();
  // Keep a full reservation available for the next midnight scan.
  return retryableAirportRefresh(row,nowIso) && await airportRequestBudgetAvailable(db,nowIso,125,true);
}
