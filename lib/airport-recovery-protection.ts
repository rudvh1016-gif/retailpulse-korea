import { airportPopulationChanged } from './congestion-retry';

// Match the entire classified pre-storage failure. Never open on bare NETWORK,
// HTTP errors, auth/quota hints, ordinary timeouts, body failures or extra text.
export function initialA1ConnectTimeout(detail?: string | null) {
  return /^failureStage=FETCH failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT attempts=1 elapsedMs=\d{1,7} retryExhausted=false responsePhase=BEFORE_HEADERS timeoutMs=30000$/.test(detail ?? '');
}

// The previous collector had no phase diagnostics. This permits an independently
// authorised fresh scan only; completed attempts are never reopened or resumed.
function exhaustedA1ConnectTimeout(detail?: string | null) {
  return /^failureStage=FETCH failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT attempts=1 elapsedMs=\d{1,7} retryExhausted=true$/.test(detail ?? '');
}

/** Small DB-only guard shared by admission and the queued A1-only collector. */
export async function airportMidnightSourceBlocked(db: Pick<D1Database, 'prepare'> | undefined) {
  if (!db) return true;
  const row = await db.prepare('SELECT status,detail FROM source_health WHERE source_id=? LIMIT 1')
    .bind('INCHEON_FLIGHT_DETAIL').first<{ status: string; detail: string | null }>();
  // A1 success persists LIVE in source_health; failure detail still vetoes it.
  // Status codes count only as httpStatus=NNN: a LIVE/STALE success detail
  // carries plain counts ("changed rows 403") that must not veto.
  // Source health never grants a recovery admission on its own.
  const retryable = row && (airportPopulationChanged(row) || (row.status === 'ERROR' &&
    (initialA1ConnectTimeout(row.detail) || exhaustedA1ConnectTimeout(row.detail))));
  return !row || (!['LIVE', 'SUCCESS', 'STALE'].includes(row.status) && !retryable) ||
    /\bhttpStatus=(?:401|403|406|429)\b|QUOTA|THROTTL|BLOCKED|AUTH|SCHEMA/i.test(row.detail ?? '');
}
