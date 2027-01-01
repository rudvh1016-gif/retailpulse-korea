import { collectDutyFreeExim } from './duty-free-reference';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { readDutyFreeEximSnapshot } from '../lib/duty-free-exim-store';
import { dutyFreeCoverage, dutyFreeRunStatus } from '../lib/duty-free-exchange';
import { resolveProductionDatabaseConfig } from './production-database';

if(process.env.ENABLE_PRODUCTION_COLLECTOR!=='true')throw new Error('production_collector_not_enabled');
if(!process.env.CLOUDFLARE_D1_WRITE_TOKEN?.trim())throw new Error('missing_dedicated_d1_write_token');
const {accountId,databaseId,apiToken}=resolveProductionDatabaseConfig('production');
const db=new CloudflareD1RestDatabase(accountId,databaseId,apiToken);
const prime=process.argv.includes('--prime');
// The first deploy must not replace a working reader with an empty bank table.
// Later deploys never depend on a network call to the bank.
if(prime){
  const existing=await db.prepare('SELECT 1 FROM duty_free_exim_daily LIMIT 1').all();
  if(!existing.success)throw Error('D1_REFERENCE_CHECK_FAILED');
  if(existing.results.length){console.log('EXIM_ALREADY_INITIALIZED');process.exit(0);}
}
const outcomes=await collectDutyFreeExim(db as unknown as D1Database);
for(const outcome of outcomes)console.log(JSON.stringify({source:'DUTY_FREE_EXCHANGE',...outcome}));
// A cooldown skip is not proof that today's rate exists. Witness the actual stored day.
const checkedAt=new Date();
const snapshot=await readDutyFreeEximSnapshot(db as unknown as D1Database,checkedAt).catch(async error=>{
  // GitHub may run the merged scheduler before the matching Worker migration.
  if(!prime&&outcomes.every(row=>row.providerRequests===0)
    &&error instanceof Error&&/no_such_table:_duty_free_exim_(?:attempt|daily)\b/i.test(error.message)){
    const migration=await db.prepare("SELECT 1 FROM d1_migrations WHERE name='0039_duty_free_exim.sql' LIMIT 1").all();
    if(migration.success&&!migration.results.length){
      console.warn('::warning title=Duty-free schema pending::0039 not applied. No provider request made.');
      process.exit(0);
    }
  }
  throw error;
});
const coverage=dutyFreeCoverage(snapshot,checkedAt.getTime());
for(const row of coverage)console.log(JSON.stringify({source:'DUTY_FREE_EXCHANGE_COVERAGE',...row}));
console.log(JSON.stringify({usageSource:'D1_RESPONSE_META_INVOCATION_ONLY',...db.usageSnapshot()}));
const runStatus=dutyFreeRunStatus(outcomes,coverage);
const rate=snapshot.sources[0].observation;
if(rate)console.log(JSON.stringify({source:'DUTY_FREE_BANK_REFERENCE',day:rate.serviceDateKst,
  publication:rate.publicationDateKst,krwPerUsd:rate.krwPerUnit}));
if(prime&&!coverage.some(row=>row.state==='CURRENT'))throw Error('FIRST_BANK_RATE_UNAVAILABLE');
// Preserve visible stale/next-due evidence without a failed workflow every 15 minutes during a guard.
for(const warning of runStatus.warnings)console.warn(`::warning title=Duty-free data not current::${warning.replace(/%/g,'%25').replace(/\r/g,'%0D').replace(/\n/g,'%0A')}`);
process.exitCode=runStatus.exitCode;
