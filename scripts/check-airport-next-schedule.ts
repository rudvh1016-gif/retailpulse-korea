import { appendFileSync } from 'node:fs';
import { nextScheduleContext, runNextSchedule } from '../lib/airport-next-schedule';
import { readAirportRunSnapshot } from '../lib/airport-midnight-recovery';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { fetchOfficialJson } from '../lib/source-adapters';
import { resolveProductionDatabaseConfig } from './production-database';

const now=()=>new Date().toISOString();
if (nextScheduleContext(process.env,now())) {
  try {
    const {accountId,databaseId,apiToken}=resolveProductionDatabaseConfig('production');
    const db=new CloudflareD1RestDatabase(accountId,databaseId,apiToken) as unknown as D1Database;
    const result=await runNextSchedule({db,env:process.env,now,fetcher:fetchOfficialJson,
      readSnapshot:at=>readAirportRunSnapshot(at,fetch,process.env.GITHUB_TOKEN)});
    console.log(JSON.stringify({airportNextSchedule:result}));
    if(result.state==='ELIGIBLE' && 'coverage' in result && process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT,`a1_next_date=${result.coverage.serviceDate}\n`);
    if(['SCAN_FAILED','STORAGE_UNVERIFIED','KEY_UNAVAILABLE','INCOMPLETE_PROVIDER_SCHEDULE','UNVERIFIED'].includes(result.state))
      process.exitCode=1;
  } catch {
    console.error('airportNextSchedule=UNVERIFIED; no unverified schedule accepted');
    process.exitCode=1;
  }
}
