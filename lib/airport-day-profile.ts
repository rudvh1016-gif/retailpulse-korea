/**
 * One day's departures in a compact form that can be compared with other
 * days: per terminal, the physical departures, their scheduled hours, their
 * evidenced gate sides and their destinations.
 *
 * The same function builds the stored history (lib/airport-composition-history.ts,
 * run by the existing airport collector) and the current day (the airport-days
 * read route), so a comparison never mixes two definitions. Codeshares count
 * once (newest row), cancelled flights are left out and counted apart, and
 * sides come from summarizeGateSides with the gate table of `sidesVersion`.
 *
 * `complete` is true only when a successful scan of the airport feed covering
 * the day ran after the day had ended; a day still in progress is never
 * compared as if it were a whole past day.
 */
import { operatingDesignator } from "./airline-ranking";
import type { Zones, Matrix } from "./close-zones";
import { AIRPORT_SIDES_VERSION, gateSideOf, boardingAreaOf, summarizeGateSides, type SideFlightRow } from "./airport-sides";
import { dailyFlightHours, latestDayFlights, cancelledFlight } from "./airport-flight-hours";
import { destinationOf, normalizeDestination, DESTINATIONS_VERSION } from "./airport-destinations";

export const PROFILE_VERSION = 1;

export interface ProfileRow extends SideFlightRow {
  airportCode?: unknown;
  operatingFlight?: unknown;
}

export interface TerminalProfile {
  total: number;
  /** Departures by scheduled KST hour, 0..23. */
  hours: number[];
  /** Exact scheduled KST half hours; absent on legacy profiles. */
  halfHours?: number[];
  /** Evidenced gate sides, east / west / centre / unconfirmed. */
  sides: [number, number, number, number];
  /** Stored destination name (normalised) -> departures. */
  destinations: Record<string, number>;
}

export interface DayProfile {
  v: typeof PROFILE_VERSION;
  day: string;
  sidesVersion: string;
  complete: boolean;
  T1: TerminalProfile;
  T2: TerminalProfile;
  CONCOURSE: TerminalProfile;
  unknownBuilding: number;
  cancelled: number;
  zoneVersion?: string;
  zones?: Partial<Record<"T1"|"T2",Zones>>;
}

const empty = (): TerminalProfile => ({ total: 0, hours: Array.from({ length: 24 }, () => 0), halfHours: Array.from({ length: 48 }, () => 0), sides: [0, 0, 0, 0], destinations: {} });

export function dailyFlightProfile(rows: readonly ProfileRow[], day: string, complete: boolean): DayProfile {
  const sides = summarizeGateSides(rows, day);
  const countsByArea = dailyFlightHours(rows, day);
  const profile: DayProfile = {
    v: PROFILE_VERSION, day, sidesVersion: AIRPORT_SIDES_VERSION, complete,
    T1: empty(), T2: empty(), CONCOURSE: empty(), unknownBuilding: countsByArea.unknownBuilding, cancelled: countsByArea.cancelled,
  };
  for (const area of ["T1", "T2", "CONCOURSE"] as const) {
    const counts = sides.byArea[area];
    profile[area].total = countsByArea[area].total;
    profile[area].sides = [counts.EAST, counts.WEST, counts.CENTER, counts.UNVERIFIED];
    profile[area].hours = countsByArea[area].hours;
  }
  // Destinations of the same physical flights summarizeGateSides counted.
  const latest = latestDayFlights(rows, day);
  const zones:Record<'T1'|'T2',Zones>={T1:{routes:{}},T2:{routes:{},integrated:{}}};
  const usable={T1:true,T2:true};
  let precise = true;
  for (const row of latest.values()) {
    if (cancelledFlight(row)) continue;
    const scheduled = String(row.scheduledAt ?? '');
    const time = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):([0-5]\d):[0-5]\d(?:\.\d{1,3})?\+09:00$/.exec(scheduled);
    if (!time || scheduled.slice(0, 10) !== day) precise = false;
    const area = boardingAreaOf(row);
    if (area === "UNKNOWN") continue;
    if (time) profile[area].halfHours![Number(time[1]) * 2 + Math.floor(Number(time[2]) / 30)]++;
    const raw = row.airportCode === null || row.airportCode === undefined ? "" : String(row.airportCode).trim();
    const key = raw ? normalizeDestination(raw) : "";
    profile[area].destinations[key] = (profile[area].destinations[key] ?? 0) + 1;
    if(!complete || area==='CONCOURSE')continue;
    const country=destinationOf(raw)?.country,side=gateSideOf(area,row.gate);
    if(side==='UNVERIFIED')continue;
    if(!country){usable[area]=false;continue;}
    const lane=side==='EAST'?0:side==='WEST'?1:2;
    const increment=(matrix:Matrix)=>{const tuple=matrix[country]??=[0,0,0];tuple[lane]++;};
    increment(zones[area].routes);
    if(area==='T2'&&zones.T2.integrated){
      const airline=operatingDesignator(typeof row.operatingFlight==='string'?row.operatingFlight:null);
      if(!airline||(day>='2026-12-17'&&airline==='OZ'))delete zones.T2.integrated;
      else if(airline==='KE'||airline==='OZ')increment(zones.T2.integrated);
    }
  }
  // A malformed source clock must not acquire false minute precision.
  if (!precise) for (const area of ['T1', 'T2', 'CONCOURSE'] as const) delete profile[area].halfHours;
  // The matrix covers assigned gates only. Whole-airport readers still check unknownBuilding.
  if(complete){
    for(const key of ['T1','T2'] as const)if(usable[key]&&Object.keys(zones[key].routes).length){
      profile.zoneVersion=DESTINATIONS_VERSION;
      (profile.zones??={})[key]=zones[key];
    }
  }
  return profile;
}

/** A stored payload's profile, or null when it has none or another version. */
export function profileOf(payload: unknown): DayProfile | null {
  const value = (payload as { profile?: DayProfile } | null)?.profile;
  return value && value.v === PROFILE_VERSION && typeof value.day === "string" ? value : null;
}
