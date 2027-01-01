import type { Incident } from './incident-ledger';
import { matchPublicBundle, readPublicEvidence, type SourceMeasurement } from './operational-evidence';

const source='INCHEON_PASSENGER_FORECAST';
const contract='airport-passenger-forecast-v1';
const time=(value:unknown)=>typeof value==='string'?Date.parse(value):NaN;
type PublicReceipt={generatedAt?:string;readStatus?:{status?:string};sources?:Record<string,unknown>[]};

// A new successful primary can close an older transport incident only after
// both service dates, terminal totals, timestamps and hourly series agree.
export async function recheckForecastPublication(db:D1Database,prior:Incident,m:SourceMeasurement,
  runId:string,get:typeof fetch=fetch) {
  const {run,health,sample,observedAt}=m;
  if(prior.sourceId!==source || prior.failureClass!=='EXECUTION_ERROR' ||
    prior.logicalJob!=='collect-forecast.yml' || prior.contractVersion!==contract ||
    !['OPEN','DEGRADED'].includes(prior.currentState) || m.sourceId!==source || m.contractVersion!==contract ||
    m.failureClass || !m.dataValid || !m.storageValid || m.coverage!=='COMPLETE' ||
    !m.runId || run?.status!=='SUCCESS' || health?.status!=='LIVE' || health.consecutive_failures!==0 ||
    !run.detail || run.detail!==health.detail || !(time(prior.lastSeen)<time(health.last_retrieved_at) &&
      time(health.last_retrieved_at)<=time(run.started_at) && time(run.started_at)<=time(run.finished_at) &&
      time(run.finished_at)<=time(health.updated_at) && time(health.updated_at)<=time(observedAt)) ||
    !sample.length || sample.length>=192 || new Set(sample.map(row=>row.id)).size!==sample.length ||
    !sample.every(row=>row.source_id===source && row.schema_version===contract && row.quality_status==='VALID' &&
      time(row.retrievedAt)<=time(observedAt) && Number.isSafeInteger(row.expectedPassengers) &&
      Number(row.expectedPassengers)>=0))return;
  let bundle;
  try {bundle=await readPublicEvidence(observedAt,get);} catch {return;}
  if(matchPublicBundle(m,bundle)!==true)return;
  let verified=time(observedAt);
  for(const body of [bundle.today,bundle.tomorrow] as PublicReceipt[]){
    const generated=time(body.generatedAt);
    if(body.readStatus?.status!=='COMPLETE' || !(generated>=time(health.updated_at) &&
      generated<=time(observedAt)+30_000 && generated<=Date.now()) || !Array.isArray(body.sources))return;
    const receipts=body.sources.filter(row=>row?.sourceId===source);
    if(receipts.length!==1 || receipts[0].status!=='LIVE' || receipts[0].retrievedAt!==health.last_retrieved_at ||
      receipts[0].detail!==health.detail)return;
    verified=Math.max(verified,generated);
  }
  const at=new Date(verified).toISOString();
  // A concurrent run, new failure, changed receipt or row invalidates the
  // public proof. Compare the same bounded projection atomically at INSERT.
  const days=[...new Set(sample.map(row=>row.targetDate))].sort();
  await db.prepare(`INSERT INTO operational_incident_events
    (event_id,fingerprint,source_id,failure_class,contract_version,logical_job,kind,run_id,at,evidence,verified,last_good_at)
    SELECT ?,fingerprint,source_id,failure_class,contract_version,logical_job,'HEALTHY',?,?,
      'Forecast rechecked: both service dates and terminal timelines agree with current storage and public receipts',1,?
    FROM operational_incidents WHERE fingerprint=? AND current_state=? AND last_seen=?
    AND NOT EXISTS (SELECT 1 FROM operational_incident_events WHERE fingerprint=? AND kind='FAILURE' AND at>=?)
    AND EXISTS (SELECT 1 FROM collector_runs WHERE source_id=? AND run_id=? AND status='SUCCESS'
      AND started_at=? AND finished_at=? AND detail=?)
    AND NOT EXISTS (SELECT 1 FROM collector_runs WHERE source_id=? AND (started_at>? OR (started_at=? AND run_id<>?)))
    AND EXISTS (SELECT 1 FROM source_health WHERE source_id=? AND status='LIVE' AND consecutive_failures=0
      AND updated_at=? AND last_retrieved_at=? AND detail=? AND schema_version=?)
    AND (SELECT COUNT(*) FROM airport_passenger_forecast INDEXED BY airport_passenger_forecast_month_idx
      WHERE target_date IN (?,?) AND direction='departure' AND is_aggregate=1)=?
    AND NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE NOT EXISTS (
      SELECT 1 FROM airport_passenger_forecast f WHERE f.id=json_extract(j.value,'$.id')
      AND f.source_id=? AND f.schema_version=? AND f.quality_status='VALID'
      AND f.direction='departure' AND f.is_aggregate=1 AND f.terminal=json_extract(j.value,'$.terminal')
      AND f.target_date=json_extract(j.value,'$.targetDate') AND f.time_band_raw=json_extract(j.value,'$.timeBandRaw')
      AND f.target_start_at=json_extract(j.value,'$.targetStartAt') AND f.target_end_at=json_extract(j.value,'$.targetEndAt')
      AND f.retrieved_at=json_extract(j.value,'$.retrievedAt') AND f.expected_passengers=json_extract(j.value,'$.expectedPassengers')))
    ON CONFLICT(event_id) DO NOTHING`).bind(prior.fingerprint+'|HEALTHY|'+runId,runId,at,at,
      prior.fingerprint,prior.currentState,prior.lastSeen,prior.fingerprint,run.started_at,
      source,m.runId,run.started_at,run.finished_at,run.detail,source,run.started_at,run.started_at,m.runId,
      source,health.updated_at,health.last_retrieved_at,health.detail,contract,...days,sample.length,
      JSON.stringify(sample),source,contract).run();
}
