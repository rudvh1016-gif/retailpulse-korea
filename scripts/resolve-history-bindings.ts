import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { historyStores, verifiedInventory } from '../lib/d1-free-reserve';
import { checkHistoryStore } from '../lib/history-distribution';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { resolveProductionDatabaseConfig } from './production-database';
import { readCloudflareConfig, validateCloudflareEnvironment } from './validate-cloudflare-environment.mjs';
import { fetchOnce } from './d1-maintenance';

const bindings = { flights:'FLIGHTS_HISTORY_DB', passengerForecast:'PASSENGERS_HISTORY_DB' } as const;
type Role = keyof typeof bindings;
export async function resolveBindings(config: Awaited<ReturnType<typeof readCloudflareConfig>>, inventory:unknown,
  probe:(role:Role,id:string)=>Promise<void>) {
  validateCloudflareEnvironment(config,'production');
  const dbs = config.env.production.d1_databases as { binding:string; database_id:string; database_name:string }[];
  const byName = (name:string) => dbs.find(d=>d.binding===name)?.database_id;
  const {list} = verifiedInventory(inventory,byName('DB')!,byName('A4_OVERFLOW_DB')!);
  const additions=[];
  for (const role of Object.keys(bindings) as Role[]) {
    const entry=list.find(d=>d.name===historyStores[role]);
    if (!entry || byName(bindings[role]) || entry.file_size===0 ||
        config.env.staging.d1_databases.some((s:{database_id:string})=>s.database_id===entry.uuid)) {
      throw Error('HISTORY_BINDING_UNVERIFIED');
    }
    await probe(role,entry.uuid);
    additions.push({binding:bindings[role],database_name:entry.name,database_id:entry.uuid});
  }
  dbs.push(...additions);
  return config;
}

async function writeProductionConfig() {
  if (process.env.RPK_DEPLOYMENT_STAGE!=='production') throw Error('HISTORY_PRODUCTION_ONLY');
  const {accountId,apiToken}=resolveProductionDatabaseConfig('production');
  const response=await fetchOnce('https://api.cloudflare.com/client/v4/accounts/'+accountId+'/d1/database?per_page=100',
    {headers:{authorization:'Bearer '+apiToken}});
  const config=await resolveBindings(await readCloudflareConfig(),await response.json(),(role,id)=>
    checkHistoryStore(new CloudflareD1RestDatabase(accountId,id,apiToken,fetchOnce),role));
  // Same directory as the source config so relative paths stay unchanged. No IDs in Git.
  await writeFile('wrangler.history.generated.jsonc',JSON.stringify(config),{mode:0o600});
  console.log('HISTORY_BINDINGS_VERIFIED flights passengerForecast');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  writeProductionConfig().catch(()=>{ console.error('HISTORY_BINDINGS_UNVERIFIED');process.exitCode=1; });
}
