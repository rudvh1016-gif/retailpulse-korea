// Only run from the existing production-collector lock, using fresh account counters.
import { additionalRoles, loadAdditionalRole, type AdditionalRole } from './d1-additional-roles';
import { verifyAdditionalStore } from './d1-additional-store';
import { inspectAdditionalInventory } from './d1-extra-inventory';
import { verifiedInventory } from './d1-free-reserve';
import { historyBudget } from './d1-history';
import { maintenanceLimits } from './d1-maintenance-guard';
import type { CloudflareD1RestDatabase } from './d1-rest';
import { isValidKstDay } from './kst';

interface Options {
  inventory: ReturnType<typeof verifiedInventory>;
  primary: string;
  overflow: string;
  approvedPin?: string|null;
  database: (id:string)=>CloudflareD1RestDatabase;
  utcDay: string;
  apply: boolean;
  automatic: boolean;
  rowsWritten: number;
  rowsRead: number;
}
type State = Awaited<ReturnType<typeof inspectAdditionalInventory>>['states'][number];
type Status = Exclude<State['state'],'APPROVED'> | 'DEFERRED_BUDGET' | 'DRY_RUN' | 'COMPLETE' | 'PARTIAL';
type Check = Awaited<ReturnType<typeof verifyAdditionalStore>>;
type Summary = Check & {role:AdditionalRole;sourceDay:string;count:number};
const budget = {reads:100_000,writes:160,bytes:5_000_000};

export async function runAdditionalRoles(options:Options) {
  try { return await run(options); }
  catch (error) {
    if (error instanceof Error && /^HISTORY_[A-Z_]{1,50}$/.test(error.message)) throw error;
    throw Error('HISTORY_ADDITIONAL_UNVERIFIED');
  }
}

async function run({inventory,primary,overflow,approvedPin,database,utcDay,apply,automatic,rowsRead,rowsWritten}:Options) {
  if (!isValidKstDay(utcDay)||typeof apply!=='boolean'||typeof automatic!=='boolean') throw Error('HISTORY_INVALID_TARGET');
  const clients=new Map<string,CloudflareD1RestDatabase>();
  function connection(id:string) {
    let db=clients.get(id);
    if (!db) {
      db=database(id);
      if ([...clients.values()].includes(db)) throw Error('HISTORY_INVALID_TARGET');
      clients.set(id,db);
    }
    return db;
  }
  const roles:Summary[]=[];
  const states:State[]=[];
  let pin:string|null=null;
  let reservedBytes=0;
  function usage(readReserve=0,writeReserve=0) {
    let reads=0,writes=0;
    for(const db of clients.values()){
      const m=db.usageSnapshot();
      if(m.unmeasuredStatements || !Number.isSafeInteger(m.rowsRead) || m.rowsRead<0 ||
          !Number.isSafeInteger(m.rowsWritten) || m.rowsWritten<0) throw Error('HISTORY_BUDGET');
      reads+=m.rowsRead;
      writes+=m.rowsWritten;
    }
    if (reads+readReserve>budget.reads || writes+writeReserve>budget.writes || reservedBytes>budget.bytes) {
      throw Error('HISTORY_BUDGET');
    }
    return {rowsRead:reads,rowsWritten:writes,reservedBytes};
  }
  function report(status:Status) {
    const count=(s:Check['status'])=>roles.filter(r=>r.status===s).length;
    return {pin,status,states,roles,counts:{copied:count('COPIED'),verified:count('VERIFIED'),
      empty:count('EMPTY'),review:count('CORRECTION_REVIEW')},usage:usage()};
  }
  function checkDay() {
    const at=new Date().toISOString();
    if (!at.startsWith(utcDay) || at.slice(11,16)>='23:55') throw Error('HISTORY_BILLING_DAY_CHANGED');
  }

  const account={rowsRead,rowsWritten};
  const verified=verifiedInventory({success:true,result:inventory.list},primary,overflow);
  if (verified.used!==inventory.used) throw Error('HISTORY_INVALID_TARGET');
  if (!historyBudget(account) || !historyBudget({rowsRead:rowsRead+budget.reads,rowsWritten:rowsWritten+(apply?budget.writes:0)}) ||
      !maintenanceLimits(account,verified.used).allowCopies) return report('DEFERRED_BUDGET');
  if (apply) checkDay();
  const inspection=await inspectAdditionalInventory(verified,primary,overflow,approvedPin,async id=>{
    const db=connection(id);
    const r=await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*'
      AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name LIMIT 33`).all<{name:string}>();
    if (!r.success || r.meta?.rows_written!==0 || !Number.isSafeInteger(r.meta.rows_read) ||
        r.meta.rows_read!<0 || r.meta.rows_read!>1000 || db.usageSnapshot().unmeasuredStatements) {
      throw Error('HISTORY_READ_FAILED');
    }
    return {bytes:r.meta.size_after!,tables:r.results.map(r=>r.name)};
  });
  states.push(...inspection.states);
  pin=inspection.pin;
  if (usage().rowsWritten) throw Error('HISTORY_INVALID_TARGET');
  if (!inspection.stores || !pin || approvedPin!==pin) {
    for(const status of ['AT_CAPACITY','UNVERIFIED','PIN_MISMATCH','REVIEW_REQUIRED'] as const) {
      if(states.some(s=>s.state===status)) return report(status);
    }
    return report('UNVERIFIED');
  }
  // Validate all sources and schemas before the first write.
  const source=connection(primary);
  const ready=[];
  for(const role of additionalRoles){
    usage(role==='forecast'||role==='operations'?23_000:13_000);
    const entry=await loadAdditionalRole(source,role,utcDay);
    const target=connection(inspection.stores[role]);
    const dry=await verifyAdditionalStore(target,role,entry,false);
    const summary={role,sourceDay:entry.sourceDay,count:entry.rows.length,...dry};
    roles.push(summary);
    if (dry.status==='DRY_RUN') ready.push({role,target,entry,summary});
  }
  if (usage().rowsWritten) throw Error('HISTORY_INVALID_TARGET');
  if (!apply) return report('DRY_RUN');
  for (const {role,target,entry,summary} of ready) {
    checkDay();
    usage(8_000,32);
    const reserve=summary.payloadBytes+65536;
    if (reservedBytes+reserve>budget.bytes) throw Error('HISTORY_BUDGET');
    const saved=await verifyAdditionalStore(target,role,entry,true,!automatic);
    if (saved.status==='COPIED') reservedBytes+=reserve;
    Object.assign(summary,saved);
    usage();
  }
  return report(roles.every(r=>r.status==='COPIED'||r.status==='VERIFIED')?'COMPLETE':'PARTIAL');
}
