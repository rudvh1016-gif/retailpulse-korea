import { publicAreaIds } from './areas';
import type { Incident } from './incident-ledger';
import { expectedWeatherIssuedAt } from './collection-recovery';
import { fullyVerified, matchPublicEvidence, readPublicSummary, type SourceMeasurement } from './operational-evidence';

const source = 'KMA_VILAGE_FCST';
const contract = 'kma-vilage-fcst-v2';
const timestamp = (value:unknown) => typeof value === 'string' ? Date.parse(value) : NaN;
type Row = Record<string,unknown>;

// A deploy can observe the new issuance between :30 and the existing :40
// recovery. A later primary can also verify a previous execution error. Never turn the
// earlier recovery attempt into a success after the fact.
export async function recheckWeatherPublication(db:D1Database, prior:Incident, m:SourceMeasurement,
  recoveryId:string, get:typeof fetch=fetch, afterRecovery=false) {
  const {run,health,sample,observedAt:at}=m;
  const execution=prior.failureClass==='EXECUTION_ERROR' && timestamp(prior.lastSeen)<timestamp(health?.last_retrieved_at);
  const primary=execution && !afterRecovery;
  if (prior.sourceId!==source || (!execution && prior.failureClass!=='PARTIAL_DATA') || prior.logicalJob!=='collect-weather.yml' ||
    !['OPEN','DEGRADED'].includes(prior.currentState) || prior.contractVersion!==contract ||
    m.sourceId!==source || m.contractVersion!==contract || m.failureClass || !m.dataValid || !m.storageValid ||
    m.coverage!=='COMPLETE' || !m.runId || !run || !health || run.status!=='SUCCESS' || health.status!=='LIVE' ||
    health.consecutive_failures!==0 || run.detail!==health.detail || sample.length!==publicAreaIds.length) return;
  const {issuedAt,baseDate,baseTime}=expectedWeatherIssuedAt(new Date(at));
  const issued=timestamp(issuedAt), retrieved=timestamp(health.last_retrieved_at);
  if (!String(run.detail).includes('base '+baseDate+baseTime+';') ||
      !(issued<=retrieved && retrieved<=timestamp(run.started_at) && timestamp(run.started_at)<=timestamp(run.finished_at) &&
        timestamp(run.finished_at)<=timestamp(health.updated_at) && timestamp(health.updated_at)<=timestamp(at)) ||
      !publicAreaIds.every(area=>sample.some(row=>row.area===area && row.source_id===source &&
        row.issued_at===issuedAt && row.schema_version===contract && row.quality_status==='VALID' &&
        timestamp(row.retrieved_at)>=issued && timestamp(row.retrieved_at)<=timestamp(at) &&
        Number.isSafeInteger(row.temperature_tenth_c) && Number.isSafeInteger(row.precipitation_probability) &&
        Number(row.precipitation_probability)>=0 && Number(row.precipitation_probability)<=100 &&
        typeof row.condition_code==='string' && row.condition_code && typeof row.source_hash==='string' && /^[a-f0-9]{64}$/.test(row.source_hash)))) return;

  let body;
  try {
    body=await readPublicSummary(get) as {generatedAt?:string; readStatus?:{status?:string};
      sources?:Row[]; areas?:Record<string,{weather?:Row[]}>};
  } catch {return;}
  const generated=timestamp(body?.generatedAt);
  if (body?.readStatus?.status!=='COMPLETE' || !Array.isArray(body.sources) ||
      !(generated>=timestamp(health.updated_at) && generated<=timestamp(at)+15_000 && generated<=Date.now()) ||
      !fullyVerified({...m,publicValid:matchPublicEvidence(m,body)})) return;
  const receipts=body.sources.filter(row=>row?.sourceId===source);
  if (receipts.length!==1 || receipts[0].status!=='LIVE' || receipts[0].retrievedAt!==health.last_retrieved_at ||
      receipts[0].detail!==health.detail || !sample.every(row=>{
        const weather=body.areas?.[String(row.area)]?.weather;
        if (!Array.isArray(weather)) return false;
        const targets=weather.filter(item=>item?.targetAt===row.target_at);
        return targets.length===1 && targets[0].area===row.area && targets[0].conditionCode===row.condition_code;
      })) return;

  // A new error, a replaced forecast or a different collection while reading
  // the public site invalidates the witness. Only append a bounded proof.
  const verifiedAt=new Date(Math.max(timestamp(at),generated)).toISOString();
  await db.prepare(`INSERT INTO operational_incident_events
    (event_id,fingerprint,source_id,failure_class,contract_version,logical_job,kind,run_id,at,evidence,verified,last_good_at)
    SELECT ?,fingerprint,source_id,failure_class,contract_version,logical_job,'HEALTHY',?,?,
      'Weather rechecked: latest issuance, four stored projections and current public receipt agree',1,?
    FROM operational_incidents WHERE fingerprint=? AND current_state=? AND last_seen=?
    AND NOT EXISTS (SELECT 1 FROM operational_incident_events WHERE fingerprint=? AND kind='FAILURE' AND at>=?)
    AND EXISTS (SELECT 1 FROM collector_runs WHERE source_id=? AND run_id=? AND status='SUCCESS' AND detail=?
      AND started_at=? AND finished_at=?)
    AND NOT EXISTS (SELECT 1 FROM collector_runs WHERE source_id=? AND (started_at>? OR (started_at=? AND run_id<>?)))
    AND EXISTS (SELECT 1 FROM source_health WHERE source_id=? AND updated_at=? AND last_retrieved_at=?
      AND detail=? AND status='LIVE' AND consecutive_failures=0 AND schema_version=?)
    AND NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE NOT EXISTS (
      SELECT 1 FROM weather_forecast w WHERE w.id=json_extract(j.value,'$.id')
      AND w.source_id=? AND w.schema_version=? AND w.quality_status='VALID' AND w.issued_at=?
      AND NOT EXISTS (SELECT 1 FROM weather_forecast newer WHERE newer.source_id=w.source_id AND newer.area=w.area AND newer.issued_at>w.issued_at)
      AND w.area=json_extract(j.value,'$.area') AND w.target_at=json_extract(j.value,'$.target_at')
      AND w.retrieved_at=json_extract(j.value,'$.retrieved_at') AND w.source_hash=json_extract(j.value,'$.source_hash')
      AND w.precipitation_probability=json_extract(j.value,'$.precipitation_probability')
      AND w.temperature_tenth_c=json_extract(j.value,'$.temperature_tenth_c')
      AND w.condition_code=json_extract(j.value,'$.condition_code')))
    ON CONFLICT(event_id) DO NOTHING`).bind(prior.fingerprint+'|HEALTHY|'+recoveryId,recoveryId,verifiedAt,verifiedAt,
      prior.fingerprint,primary?prior.currentState:'DEGRADED',primary?prior.lastSeen:at,prior.fingerprint,run.started_at,
      source,m.runId,run.detail,run.started_at,run.finished_at,
      source,run.started_at,run.started_at,m.runId,source,health.updated_at,health.last_retrieved_at,health.detail,contract,
      JSON.stringify(sample),source,contract,issuedAt).run();
}
