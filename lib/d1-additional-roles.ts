import { AIRPORT_STATS_SCHEMA_VERSION } from './airport-monthly-stats';
import { decodeAirportStatsMonth, type AirportStatsOperationId } from './airport-monthly-stats-read';
import { sha256 } from './hash';
import { profileOf } from './airport-day-profile';
import type { CloudflareD1RestDatabase } from './d1-rest';
import type { Row } from './history-reader';
import { isValidKstDay, kstDayOf, shiftKstDay } from './kst';
import { DIAGNOSTIC_SOURCE_IDS } from './production-diagnostics';

export const additionalRoles = ['routes','official','forecast','operations','transfer'] as const;
export type AdditionalRole = typeof additionalRoles[number];
export type AdditionalEntry = { sourceDay:string; rows:Row[] };
export type { Row };

type Db = Pick<CloudflareD1RestDatabase,'prepare'|'usageSnapshot'>;
const airportSources = [...new Set([...Object.values(DIAGNOSTIC_SOURCE_IDS).filter(id=>id.startsWith('INCHEON_')),
  'INCHEON_TRANSFER_FORECAST'])];

function invalid(): never { throw Error('HISTORY_SOURCE_UNVERIFIED'); }

// One closed day at a time. Seek back across missing days by index, retaining
// the selected source date (never relabel a previous day's data as today's).
export async function loadAdditionalRole(db:Db, role:AdditionalRole, utcDay:string): Promise<AdditionalEntry> {
  if (!additionalRoles.includes(role) || !isValidKstDay(utcDay)) throw Error('HISTORY_INVALID_TARGET');
  const from = shiftKstDay(utcDay,-31);
  const due = shiftKstDay(utcDay,-1);
  const before = db.usageSnapshot().rowsRead;
  async function read<T extends Row>(sql:string, args:string[], limit:number) {
    const result = await db.prepare(sql).bind(...args).all<T>();
    const usage = db.usageSnapshot();
    if (!result.success || result.meta?.rows_written !== 0 || !Number.isSafeInteger(result.meta.rows_read) ||
        result.meta.rows_read! > 10_000 || usage.unmeasuredStatements || usage.rowsRead-before>12_000 ||
        result.results.length > limit) invalid();
    return result.results;
  }
  function dayOf(value:unknown, earliest=from) {
    if (!isValidKstDay(value) || value<earliest || value>due) invalid();
    return value;
  }
  if (role==='routes') {
    // The composition collector already resolves codeshares, cancellations and
    // concourse gates. Copy only its terminal/destination counts, not the blob.
    const [record] = await read<{day:string;profile:string}>(`SELECT day,json_extract(payload,'$.profile') AS profile
      FROM airport_daily_composition WHERE day>=? AND day<? AND json_extract(payload,'$.profile.complete')=1
      ORDER BY day DESC LIMIT 1`,[from,utcDay],1);
    if (!record) return {sourceDay:due,rows:[]};
    const sourceDay = dayOf(record.day);
    const profile = profileOf({profile:JSON.parse(record.profile)});
    if (!profile?.complete || profile.day!==sourceDay) invalid();
    const rows:Row[] = [];
    for (const terminal of ['T1','T2','CONCOURSE'] as const) {
      const {destinations,total} = profile[terminal];
      if (!destinations || typeof destinations!=='object' || Array.isArray(destinations)) invalid();
      let count=0;
      for (const destination of Object.keys(destinations).sort()) {
        const departures=destinations[destination];
        if (!Number.isSafeInteger(departures) || departures<0) invalid();
        rows.push({id:terminal+'/'+destination,terminal,destination,departures});
        count+=departures;
      }
      if (count!==total || rows.length>2000) invalid();
    }
    return {sourceDay,rows};
  }
  if (role==='official') {
    const cutoff = utcDay.slice(0,7);
    const last = shiftKstDay(cutoff+'-01',-1);
    const earliest = String(Number(last.slice(0,4))-1)+last.slice(4,7);
    // Publication may lag. Both official operations must refer to one month.
    const rows = await read<Row>(`SELECT operation_id AS id,month,payload,source_hash,retrieved_at
      FROM airport_monthly_stats WHERE month=(SELECT month FROM airport_monthly_stats
      WHERE month>=? AND month<? GROUP BY month HAVING count(*)=2 ORDER BY month DESC LIMIT 1)
      ORDER BY operation_id LIMIT 3`,[earliest,cutoff],2);
    if (!rows.length) return {sourceDay:last,rows};
    const month=String(rows[0].month);
    if (rows[0].id!=='ROUTE_COUNTRY_PASSENGERS' || rows[1]?.id!=='TIME_BAND_PASSENGERS' ||
        rows[1].month!==month || !isValidKstDay(month+'-01') || month<earliest || month>=cutoff) invalid();
    const next = shiftKstDay(month+'-01',31).slice(0,7)+'-01';
    let complete=true;
    for (const record of rows) {
      const operationId=record.id as AirportStatsOperationId;
      const {payload,retrieved_at:retrievedAt}=record;
      if (typeof payload!=='string' || typeof retrievedAt!=='string' || !Number.isFinite(Date.parse(retrievedAt)) ||
          new Date(retrievedAt).toISOString()!==retrievedAt || kstDayOf(retrievedAt)<next || retrievedAt>=shiftKstDay(utcDay,1)) invalid();
      const decoded=decodeAirportStatsMonth({operationId,month,payload,retrievedAt});
      if (!decoded) invalid();
      const {schemaVersion,completeness}=JSON.parse(payload);
      if (schemaVersion!==AIRPORT_STATS_SCHEMA_VERSION ||
          !['COMPLETE','TOTAL_NOT_PROVIDED'].includes(completeness) ||
          await sha256({operationId,month,rows:decoded.rows,completeness})!==record.source_hash) invalid();
      for (const r of decoded.rows) {
        const counts=[r.arrivals,r.departures,r.total];
        if (!r.label.trim() || typeof r.aggregate!=='boolean' || (r.region!==null && typeof r.region!=='string') ||
            counts.every(n=>n===null) || counts.some(n=>n!==null && !Number.isSafeInteger(n)) ||
            (r.arrivals!==null && r.departures!==null && r.total!==null && r.arrivals+r.departures!==r.total) ||
            ((r.startHour!==null || r.endHour!==null) &&
             (operationId!=='TIME_BAND_PASSENGERS' || r.startHour===null || r.endHour===null ||
              !Number.isInteger(r.startHour) || !Number.isInteger(r.endHour) ||
              r.startHour<0 || r.startHour>=r.endHour || r.endHour>24))) invalid();
      }
      if (!decoded.rows.length || decoded.completeness!=='COMPLETE') complete=false;
    }
    return {sourceDay:shiftKstDay(next,-1),rows:complete?rows:[]};
  }
  if (role==='transfer') {
    const rows = await read<Row>(`SELECT terminal AS id,* FROM airport_transfer_forecast
      WHERE service_date=(SELECT service_date FROM airport_transfer_forecast WHERE service_date>=? AND service_date<?
      GROUP BY service_date HAVING count(*)=2 ORDER BY service_date DESC LIMIT 1)
      ORDER BY terminal LIMIT 3`,[from,utcDay],2);
    if (!rows.length) return {sourceDay:due,rows};
    const sourceDay=dayOf(rows[0].service_date);
    if (rows[0].id!=='T1' || rows[1]?.id!=='T2' || rows.some(r=>r.service_date!==sourceDay ||
        r.basis!=='ARRIVAL_TRANSFER_SECURITY' || r.quality_status!=='OFFICIAL_FORECAST' ||
        !Number.isSafeInteger(r.expected_transfer_passengers) || Number(r.expected_transfer_passengers)<0)) invalid();
    return {sourceDay,rows};
  }
  if (role==='forecast') {
    const [latest] = await read<{target_at:string}>(`SELECT target_at FROM airport_forecast_versions
      INDEXED BY airport_forecast_versions_target_idx WHERE target_at>=? AND target_at<?
      ORDER BY target_at DESC LIMIT 1`,[from,utcDay],1);
    if (!latest) return {sourceDay:due,rows:[]};
    const sourceDay=dayOf(latest.target_at.slice(0,10));
    const rows = await read<Row>(`SELECT * FROM airport_forecast_versions INDEXED BY airport_forecast_versions_target_idx
      WHERE target_at>=? AND target_at<? ORDER BY target_at,id LIMIT 2001`,[sourceDay,shiftKstDay(sourceDay,1)],2000);
    if (!rows.length) invalid();
    return {sourceDay,rows};
  }

  // One descending index seek per allowlisted source, then one bounded range
  // per source. Never transfer run IDs, arbitrary error text or request details.
  const seeks = airportSources.map(()=>`coalesce((SELECT max(started_at) FROM collector_runs INDEXED BY
    collector_source_start_unique WHERE source_id=? AND started_at>=? AND started_at<?),'')`).join(',');
  const [latest] = await read<Row>('SELECT max('+seeks+') AS at',
    airportSources.flatMap(id=>[id,from,utcDay]),1);
  if (!latest?.at) return {sourceDay:due,rows:[]};
  const sourceDay=dayOf(String(latest.at).slice(0,10));
  const rows = await read<Row>(`SELECT source_id AS id,count(*) AS runs,sum(ok) AS successes,
    sum(records_read) AS records_read,sum(records_written) AS records_written FROM (
    SELECT source_id,status='SUCCESS' AS ok,records_read,records_written
    FROM collector_runs INDEXED BY collector_source_start_unique
    WHERE source_id IN (${airportSources.map(()=>'?').join(',')}) AND started_at>=? AND started_at<?
    LIMIT 2001) GROUP BY source_id ORDER BY source_id`,[...airportSources,sourceDay,shiftKstDay(sourceDay,1)],airportSources.length);
  if (!rows.length || rows.reduce((n,r)=>n+Number(r.runs),0)>2000) invalid();
  return {sourceDay,rows};
}
