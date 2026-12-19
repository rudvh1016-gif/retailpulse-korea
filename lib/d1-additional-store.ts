import { additionalRoles, type AdditionalRole, type AdditionalEntry, type Row } from './d1-additional-roles';
import { encodeHistory } from './d1-history';
import { archiveLimit, archiveMargin } from './d1-maintenance-guard';
import type { CloudflareD1RestDatabase } from './d1-rest';
import { decodeReceipt } from './history-reader';
import { isValidKstDay } from './kst';

type Db = Pick<CloudflareD1RestDatabase,'prepare'|'batch'|'usageSnapshot'>;
type Receipt = { owner:string; role:string; n:number; sha:string; payload:string };
type Status = 'DRY_RUN'|'VERIFIED'|'COPIED'|'EMPTY'|'CORRECTION_REVIEW'|'BOOTSTRAP_REQUIRED';
const table='kt_role_history_v1';
const owner='KORETAIL/role-history/v1';

// The allowlisted role and the owner are immutable constraints on the table
// itself. A lookalike column list or an empty table with another owner fails.
function schema(role:AdditionalRole) {
  if (!additionalRoles.includes(role)) throw Error('HISTORY_INVALID_TARGET');
  return `CREATE TABLE ${table} (
    day TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL CHECK(owner='${owner}'),
    role TEXT NOT NULL CHECK(role='${role}'), n INTEGER NOT NULL CHECK(n BETWEEN 1 AND 2000),
    sha TEXT NOT NULL, payload TEXT NOT NULL, saved_at TEXT NOT NULL
  )`;
}

function checkRead(db:Db,result:{success:boolean;meta?:{rows_written?:number;size_after?:number;rows_read?:number}}) {
  if (!result.success || result.meta?.rows_written!==0 || !Number.isSafeInteger(result.meta.rows_read) ||
      result.meta.rows_read!>2000 || !Number.isSafeInteger(result.meta.size_after) || result.meta.size_after!<=0 ||
      db.usageSnapshot().unmeasuredStatements) throw Error('HISTORY_READ_FAILED');
  return result.meta.size_after!;
}

async function inspect(db:Db,role:AdditionalRole) {
  const expected=schema(role);
  const found=await db.prepare(`SELECT type,name,tbl_name,sql FROM sqlite_master
    WHERE lower(name)=? OR lower(tbl_name)=? OR instr(lower(sql),?)>0 LIMIT 3`)
    .bind(table,table,table).all<{type:string;name:string;tbl_name:string;sql:string|null}>();
  const bytes=checkRead(db,found);
  const rows=found.results;
  if (!rows.length) return {exists:false,bytes};
  if (rows.length!==2 || !rows.every(r=>r.tbl_name===table) ||
      !rows.some(r=>r.type==='table' && r.name===table && r.sql===expected) ||
      !rows.some(r=>r.type==='index' && r.name==='sqlite_autoindex_'+table+'_1' && r.sql===null)) {
    throw Error('HISTORY_UNSAFE_SCHEMA');
  }
  return {exists:true,bytes};
}

async function readReceipt(db:Db,role:AdditionalRole,day:string) {
  const found=await db.prepare(`SELECT owner,role,n,sha,payload FROM ${table} WHERE day=?`)
    .bind(day).all<Receipt>();
  checkRead(db,found);
  if (found.results.length>1) throw Error('HISTORY_READ_FAILED');
  const record=found.results[0];
  if (!record) return null;
  if (record.owner!==owner) throw Error('HISTORY_UNSAFE_SCHEMA');
  return decodeReceipt(record,role);
}

// Independent recovery read. No source table or live binding is modified.
export async function readAdditionalHistory(db:Db,role:AdditionalRole,sourceDay:string) {
  if (!isValidKstDay(sourceDay)) throw Error('HISTORY_INVALID_TARGET');
  return (await inspect(db,role)).exists ? readReceipt(db,role,sourceDay) : null;
}

export async function verifyAdditionalStore(db:Db,role:AdditionalRole,entry:AdditionalEntry,apply:boolean,allowCreate=true) {
  const {sourceDay,rows}=entry;
  if (!isValidKstDay(sourceDay) || !additionalRoles.includes(role) || rows.length>2000) throw Error('HISTORY_INVALID_TARGET');
  const before=db.usageSnapshot();
  const store=await inspect(db,role);
  const prior=store.exists ? await readReceipt(db,role,sourceDay) : null;
  const report=(status:Status,payloadBytes=0)=>({status,payloadBytes,writtenBytes:status==='COPIED'?payloadBytes:0});
  if (!rows.length) return report(prior?'CORRECTION_REVIEW':'EMPTY');

  const encoded=encodeHistory([...rows]);
  const bytes=encoded.payload.length;
  const same=(saved:Row[])=>encodeHistory(saved).raw===encoded.raw;
  if (prior) return report(same(prior)?'VERIFIED':'CORRECTION_REVIEW',bytes);
  if (!same(await decodeReceipt({...encoded,role,n:rows.length},role))) throw Error('HISTORY_VERIFY_FAILED');
  if (store.bytes+archiveMargin>=archiveLimit) throw Error('HISTORY_ARCHIVE_FULL');
  if (!apply) return report('DRY_RUN',bytes);
  if (!store.exists && !allowCreate) return report('BOOTSTRAP_REQUIRED',bytes);

  // D1 batches are atomic. A racing creator or duplicate key aborts the
  // transaction. Never adopt another table via IF NOT EXISTS or overwrite.
  const batch=store.exists?[]:[db.prepare(schema(role))];
  batch.push(db.prepare(`INSERT INTO ${table}(day,owner,role,n,sha,payload,saved_at)
    VALUES(?,?,?,?,?,?,?)`).bind(sourceDay,owner,role,rows.length,encoded.sha,encoded.payload,new Date().toISOString()));
  const saved=await db.batch(batch);
  const after=db.usageSnapshot();
  if (saved.length!==batch.length || saved.at(-1)?.meta?.changes!==1 || after.unmeasuredStatements ||
      after.rowsWritten<=before.rowsWritten || after.rowsWritten-before.rowsWritten>32 ||
      saved.some(r=>!r.success || !r.meta?.size_after || r.meta.size_after>=archiveLimit)) {
    throw Error('HISTORY_VERIFY_FAILED');
  }
  const proof=await readAdditionalHistory(db,role,sourceDay);
  if (!proof || !same(proof)) throw Error('HISTORY_VERIFY_FAILED');
  return report('COPIED',bytes);
}
