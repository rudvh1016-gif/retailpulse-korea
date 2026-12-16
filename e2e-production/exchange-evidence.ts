import { dutyFreeDatedPresentation, kstExchangeDate, validDutyFreeSnapshot } from '../lib/duty-free-exchange';

// Only the production readout check can make this extra stored-data read.
// Neither the DOM under test nor a timestamp by itself establishes a new quote.
export async function confirmInitialRate(
  cached: unknown,
  initialAt: string | null,
  now: number,
  readStored: () => Promise<unknown>,
) {
  if (!validDutyFreeSnapshot(cached) || !initialAt) return cached;
  const at = Date.parse(initialAt);
  const day = kstExchangeDate(now);
  const current = dutyFreeDatedPresentation(cached, now).find((row) => row.current);
  if (
    !Number.isFinite(at) ||
    at > now ||
    kstExchangeDate(at) !== day ||
    !(at > Date.parse(cached.generatedAt)) ||
    (current && at <= Date.parse(current.verifiedAt))
  )
    return cached;
  // The app does not replace fresher SSR evidence with a pre-update cache hit.
  // Confirm it using the stored public API, never an external rate provider.
  const next = await readStored();
  if (validDutyFreeSnapshot(next) && next.todayKst === day && Date.parse(next.generatedAt) >= at) {
    const verified = dutyFreeDatedPresentation(next, now).find((row) => row.current);
    if (verified?.verifiedAt === initialAt) return next;
  }
  throw Error(
    'Initial rate is newer than the cached response but could not be confirmed against stored evidence.',
  );
}
