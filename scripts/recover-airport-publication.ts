import {publicationSlot,recoverAirportPublication} from '../lib/airport-monthly-stats';
import {CloudflareD1RestDatabase} from '../lib/d1-rest';
import {airportFetch} from './airport-transport';
import {resolveProductionDatabaseConfig} from './production-database';

async function run(now:Date){
 if(!publicationSlot(now))return;
 const env=process.env;
 if(env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_RUN_ATTEMPT!=='1'||env.ENABLE_PRODUCTION_COLLECTOR!=='true'||!env.DATA_GO_KR_SERVICE_KEY?.trim())throw Error();
 const config=resolveProductionDatabaseConfig('production');
 const client=new CloudflareD1RestDatabase(config.accountId,config.databaseId,config.apiToken);
 const report=await recoverAirportPublication({DB:client as unknown as D1Database,AIRPORT_FETCH:airportFetch(),DATA_GO_KR_SERVICE_KEY:env.DATA_GO_KR_SERVICE_KEY.trim()},now);
 console.log(JSON.stringify(report));
 if(report.pending.length)console.warn('::warning title=Airport publication pending::'+report.month+' '+report.pending.join(', '));
}
run(new Date()).catch(()=>{console.error('::error::Airport monthly publication check failed');process.exitCode=1});
