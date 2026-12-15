import { buildShiftBriefing, shiftWindow, type ShiftBriefingInput } from './shift-briefing';
import { isValidKstDay, kstDayOf, kstNowIsoOf } from './kst';
import type { AirportSide, PrepTerminal } from './business-hours';

export interface ShiftWindowInput extends Omit<ShiftBriefingInput, 'history' | 'terminal'> {
  terminal: PrepTerminal | 'all';
}

interface DepartureBand {
  startAt: string;
  endAt: string;
  total: number;
  /** Selected main-building side plus central gates, never a partial count. */
  area: number | null;
}

export interface ShiftWindowResult {
  day: string;
  terminal: ShiftWindowInput['terminal'];
  side: AirportSide | null;
  retrievedAt: string;
  checkedAt: string;
  current: DepartureBand;
  next: DepartureBand | null;
}

/** These are airport time bands, not totals for the saved shift. Keep the
 * existing shift selector's physical-flight, scan and gate evidence rules. */
export function buildShiftWindow(input: ShiftWindowInput): ShiftWindowResult | null {
  const { day, nowIso, terminal, side, hours, flights } = input;
  const now = Date.parse(nowIso);
  if (!Number.isFinite(now) || !isValidKstDay(day) || kstDayOf(nowIso) !== day || !flights?.retrievedAt) return null;
  if (terminal === 'all' && side !== null) return null;
  const checkedAt = input.checkedAt ?? flights.retrievedAt;
  if (Date.parse(checkedAt) < Date.parse(flights.retrievedAt)) return null;
  // A building covered only by a held schedule is missing, not zero.
  const fallback = flights.terminalFallbacks;
  if (terminal !== 'T1' && fallback?.T2) return null;
  if (terminal !== 'T2' && (fallback?.T1 || fallback?.CONCOURSE)) return null;
  const shift = shiftWindow(day, hours);
  if (!shift || now >= Date.parse(shift.endAt)) return null;

  // Use the displayed KST minute. 23:00–00:00 is supported, 23:01–00:01
  // needs a second day's evidence and must never be shortened to 59 minutes.
  const start = Math.floor(now / 60_000) * 60_000;
  const midnight = Date.parse(`${day}T00:00:00+09:00`) + 24 * 3_600_000;
  const clock = (ms: number) => kstNowIsoOf(new Date(ms).toISOString());
  function band(from: number): DepartureBand | null {
    const to = from + 3_600_000;
    if (to > midnight) return null;
    const startAt = clock(from), endAt = clock(to);
    const interval = { open: startAt.slice(11, 16), close: endAt.slice(11, 16) };
    function count(scope: PrepTerminal, area: AirportSide | null) {
      const { current } = buildShiftBriefing({ ...input, terminal: scope, side: area, hours: interval, history: null });
      return current.status === 'READY' ? current.total : null;
    }
    if (terminal === 'all') {
      // The T1 count already includes the concourse.
      const t1 = count('T1', null), t2 = count('T2', null);
      return t1 === null || t2 === null ? null : { startAt, endAt, total: t1 + t2, area: null };
    }
    const total = count(terminal, null);
    return total === null ? null : { startAt, endAt, total, area: side ? count(terminal, side) : null };
  }
  const current = band(start);
  if (!current) return null;
  return { day, terminal, side, retrievedAt: flights.retrievedAt, checkedAt,
    current, next: band(start + 3_600_000) };
}
