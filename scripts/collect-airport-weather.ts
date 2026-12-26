import { appendFileSync } from 'node:fs';
import { dailyQuotaReport } from './d1-daily-report';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { resolveProductionDatabaseConfig } from './production-database';
import { accountUsage,fetchOnce } from './d1-maintenance';
import { claimAirportMetarAttempt } from '../lib/airport-metar-store';
import { weatherDates, weatherForDay, saveDays } from '../lib/airport-weather-days';
import { weatherRequest } from '../lib/airport-weather-provider';

async function run(){
  const env=process.env;
  if(env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_RUN_ATTEMPT!=='1'||env.ENABLE_PRODUCTION_COLLECTOR!=='true'||
     !env.DATA_GO_KR_SERVICE_KEY?.trim()||!env.CLOUDFLARE_D1_WRITE_TOKEN?.trim())throw Error();
  const config=resolveProductionDatabaseConfig('production');
  const client=new CloudflareD1RestDatabase(config.accountId,config.databaseId,config.apiToken,fetchOnce);
  const db=client as unknown as D1Database;
  const read=await client.prepare("SELECT next_allowed_at FROM airport_metar_attempt WHERE station='RKSI'").all<{next_allowed_at:string}>();
  const next=read.results[0],size=read.meta?.size_after;
  // Leave at least 1 MB free for the primary collectors. Never claim on missing measurements.
  if(!read.success||!size||size>499000000)return {status:'STORAGE_RESERVED',providerRequests:0};
  const at=new Date().toISOString();
  if(next&&next.next_allowed_at>at)return {status:'NOT_DUE',providerRequests:0};
  const usage=await accountUsage(at.slice(0,10),config);
  const report=dailyQuotaReport(at.slice(0,10),usage);
  for(const warning of report.warnings)console.warn(warning);
  if(env.GITHUB_STEP_SUMMARY) {
    try { appendFileSync(env.GITHUB_STEP_SUMMARY,report.summary); }
    catch { console.warn('::warning::D1 usage summary unavailable.'); }
  }
  if(!usage||usage.rowsRead>4900000||usage.rowsWritten>98000||!new Date().toISOString().startsWith(at.slice(0,10)))
    return {status:'BUDGET_UNVERIFIED_OR_RESERVED',providerRequests:0};
  const now=new Date(),lease=crypto.randomUUID();
  const [,today,tomorrow]=weatherDates(now.toISOString());
  const current=await weatherForDay(db,today);
  const future=await weatherForDay(db,tomorrow);
  // Request one product per lease. Keep at least one observation between forecast attempts.
  const issued=Date.parse(future.forecast?.issuedAt??'');
  const lastObservation=Date.parse(current.observation?.retrievedAt??'');
  const freshObservation=next && lastObservation>=Date.parse(next.next_allowed_at)-90*60000;
  // If METAR was unreachable, use an occasional forecast slot instead of leaving the whole day blank.
  const reserveForecast=!Number.isFinite(lastObservation) && now.getUTCHours()%3===0;
  const forecast=!!next && (!Number.isFinite(issued)||now.getTime()-issued>=6*3600000) &&
    (freshObservation||reserveForecast);
  if(!await claimAirportMetarAttempt(db,now,lease))return {status:'NOT_DUE',providerRequests:0};
  const {result,days}=await weatherRequest(env.DATA_GO_KR_SERVICE_KEY,forecast,now);
  const changed=await saveDays(db,lease,new Date().toISOString(),result,days);
  return {status:result.status,product:forecast?'FORECAST':'RKSI',providerRequests:1,changed,usage:client.usageSnapshot()};
}
try {
  const outcome=await run();
  console.log(JSON.stringify({airportWeather:outcome}));
  if(!['OK','NOT_DUE'].includes(outcome.status))console.warn('::warning::Airport weather not refreshed. Check the provider or budget status.');
}catch{
  console.error('Airport weather verification failed. No automatic retry.');
  process.exitCode=1;
}
