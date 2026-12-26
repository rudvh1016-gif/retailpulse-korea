import { DatabaseSync } from 'node:sqlite';
import { encodeHistory, readHistory } from './d1-history';
import { receiptRows, type Row } from './history-reader';
import { isValidKstDay, shiftKstDay } from './kst';
import type { CloudflareD1RestDatabase } from './d1-rest';

type Db = Pick<CloudflareD1RestDatabase,'prepare'|'batch'|'usageSnapshot'>;
type Usage = {rowsWritten:number;rowsRead:number};
type Options = {today:string;copy:boolean;automatic:boolean;usage:Usage;now:()=>string;
  checkpoint:()=>Promise<{usage:Usage|null;bookmark:string}>};
const role='congestion';
const table='airport_congestion';
const columns='id source_id record_origin terminal zone wait_time_minutes waiting_count observed_at retrieved_at freshness schema_version quality_status source_hash wait_time_raw'.split(' ').sort();
const terminals=['T1','T2'];
const maxRows=2000;

// The maintenance path never writes into the live A4 generation or pointer tables.
// Budget for full weather retirement, all archive writes, both Seoul slots and 30k live writes.
export function hasLegacyReserve(u:Usage|null) {
  return !!u && Number.isSafeInteger(u.rowsWritten) && u.rowsWritten>=0 && u.rowsWritten<=7500 &&
    Number.isSafeInteger(u.rowsRead) && u.rowsRead>=0 && u.rowsRead<=2_800_000;
}
function invariant(ok:unknown):asserts ok {
  if (!ok) throw Error('HISTORY_CONGESTION_UNVERIFIED');
}
function measured(a:Db,b:Db) {
  const x=a.usageSnapshot(), y=b.usageSnapshot();
  invariant(!x.unmeasuredStatements && !y.unmeasuredStatements && x.rowsRead<=100000 && y.rowsRead<=20000);
}

// Reconstruct every original field locally and exercise the same per-terminal
// last-observation query used by the live reader. A bad restore never authorizes a move.
export function rehearseCongestion(rows:Row[]) {
  const data=encodeHistory(rows);
  invariant(JSON.stringify(data.keys)===JSON.stringify(columns));
  const db=new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE airport_congestion ('+columns.map(c=>c+' '+(['wait_time_minutes','waiting_count'].includes(c)?'INTEGER':'TEXT')+(c==='id'?' PRIMARY KEY':'')).join(',')+')');
    const insert=db.prepare('INSERT INTO airport_congestion VALUES ('+columns.map(()=>'?').join(',')+')');
    for (const v of data.values) insert.run(...v);
    invariant(encodeHistory(db.prepare('SELECT * FROM airport_congestion').all() as Row[]).raw===data.raw);
    for(const terminal of terminals){
      const subset=rows.filter(r=>r.terminal===terminal);
      if(!subset.length) continue;
      const last=subset.map(r=>String(r.observed_at)).sort().at(-1);
      const replay=db.prepare('SELECT * FROM airport_congestion WHERE terminal=? AND observed_at=(SELECT MAX(observed_at) FROM airport_congestion WHERE terminal=?)').all(terminal,terminal) as Row[];
      invariant(encodeHistory(replay).raw===encodeHistory(subset.filter(r=>r.observed_at===last)).raw);
    }
    return data;
  } finally { db.close(); }
}

async function firstDay(db:Db,from:string,end:string) {
  const dates:string[]=[];
  for (const terminal of terminals) {
    const r=await db.prepare(`SELECT observed_at FROM airport_congestion INDEXED BY airport_congestion_terminal_observed_idx
      WHERE terminal=? AND observed_at>=? AND observed_at<? ORDER BY observed_at LIMIT 1`).bind(terminal,from,end).all<{observed_at:string}>();
    invariant(r.success && r.meta?.rows_written===0 && r.meta.rows_read!<=10);
    if(r.results.length) dates.push(r.results[0].observed_at.slice(0,10));
  }
  return dates.sort()[0];
}

// Keep the last 56 days and at least one newer observation per source, terminal
// and checkpoint. One immutable compressed copy per historical timestamp prefix.
// An automatic move requires a DIFFERENT UTC day's durable, verified receipt.
export async function distributeCongestion(primary:Db, archive:Db, opt:Options) {
  const {today,copy,automatic}=opt;
  invariant(primary!==archive && isValidKstDay(today) && (!automatic||copy));
  const end=shiftKstDay(today,-56);
  const source=primary.usageSnapshot(),target=archive.usageSnapshot();
  if(source.rowsRead>54000 || target.rowsRead>12000 || (automatic&&!hasLegacyReserve(opt.usage))) return {status:'DEFERRED_BUDGET',moved:0};
  measured(primary,archive);
  // A retained last-known checkpoint or an ambiguous commit is never retried.
  // Seek past the last claimed date via the archive primary key, not a scan.
  const cursor=await archive.prepare(`SELECT day FROM airport_history_v1 WHERE day>='congestion-move/'
    AND day<'congestion-move0' ORDER BY day DESC LIMIT 1`).all<{day:string}>();
  invariant(cursor.success && cursor.meta?.rows_written===0 && cursor.meta.rows_read!<=16);
  const last=cursor.results[0]?.day.slice('congestion-move/'.length);
  if(last!==undefined) invariant(isValidKstDay(last)&&last<end);
  const first=await firstDay(primary,last ? shiftKstDay(last,1) : '',end);
  if (!first) return {status:'NO_BACKLOG',moved:0};
  invariant(isValidKstDay(first) && first<end);
  const checkDay=()=>{const now=opt.now();invariant(now.startsWith(today+'T') && now.slice(11,16)<'23:55');return now;};
  const batch=async(day:string)=>{
    const key='congestion/'+day;
    const q=await primary.prepare(`SELECT * FROM airport_congestion INDEXED BY airport_congestion_terminal_observed_idx
      WHERE terminal IN ('T1','T2') AND observed_at>=? AND observed_at<? LIMIT 2001`)
      .bind(day,shiftKstDay(day,1)).all<Row>();
    invariant(q.success && q.meta?.rows_written===0 && q.meta.rows_read!<6000);
    measured(primary,archive);
    const rows=q.results;
    if(rows.length>maxRows) return {status:'DEFERRED_OVERSIZE',day};
    invariant(rows.length && rows.every(r=>String(r.observed_at).startsWith(day+'T') && Number.isFinite(Date.parse(String(r.observed_at))) && terminals.includes(String(r.terminal))));
    const data=rehearseCongestion(rows);
    const prior=await archive.prepare('SELECT saved_at FROM airport_history_v1 WHERE day=?').bind(key).all<{saved_at:string}>();
    invariant(prior.success && prior.meta?.rows_written===0 && prior.meta.size_after && prior.meta.size_after+2_000_000<420_000_000);
    if(!prior.results.length) {
      if(!copy) return {status:'PREVIEW',day,n:rows.length};
      const saved=await archive.prepare('INSERT OR IGNORE INTO airport_history_v1(day,role,n,sha,payload,saved_at) VALUES(?,?,?,?,?,?)')
        .bind(key,role,rows.length,data.sha,data.payload,checkDay()).run();
      invariant(saved.success && saved.meta?.changes===1 && saved.meta.rows_written!<=5);
    }
    const proof=await readHistory(archive,role,key);
    if(proof?.raw!==data.raw) return {status:'CORRECTION_REVIEW',day};
    const restored=await receiptRows(archive,key,role);
    invariant(restored && rehearseCongestion(restored).raw===data.raw);
    measured(primary,archive);
    return {status:prior.results.length?'MATCH':'COPIED',day,n:rows.length,saved:prior.results[0]?.saved_at,data};
  };
  const candidate=await batch(first);
  const report={status:candidate.status,day:first,n:candidate.n,moved:0};
  if(!candidate.data || !copy) return report;
  const next=await firstDay(primary,shiftKstDay(first,1),end);
  if(next){
    invariant(isValidKstDay(next)&&next>first&&next<end);
    const prepared=await batch(next);
    if(!prepared.data) console.warn('::warning title=Congestion history::Next copy deferred '+prepared.status);
  }
  if(!automatic || !candidate.saved || !Number.isFinite(Date.parse(candidate.saved)) || candidate.saved>=today) return report;
  const structure=await primary.prepare(`SELECT type,tbl_name FROM sqlite_master WHERE tbl_name='airport_congestion'
    OR (type='table' AND lower(sql) LIKE '%references%airport_congestion%')`).all<{type:string;tbl_name:string}>();
  invariant(structure.success && structure.meta?.rows_written===0 && structure.results.every(r=>r.tbl_name===table && ['table','index'].includes(r.type))
    && structure.results.filter(r=>r.type==='table').length===1 && structure.results.filter(r=>r.type==='index').length<=3);
  const {usage,bookmark}=await opt.checkpoint();
  if(!hasLegacyReserve(usage) || !bookmark) return {...report,status:'DEFERRED_RESERVE'};
  measured(primary,archive);
  // A claim protects BOTH the UTC slot and this source partition. Never repeat
  // an ambiguous delete, even on a later day. Manual distribute cannot get here.
  const slot='congestion-slot/'+today,partition='congestion-move/'+first;
  const marker=encodeHistory([{id:first,sha:candidate.data.sha}]);
  const lock=await archive.prepare(`INSERT INTO airport_history_v1(day,role,n,sha,payload,saved_at,recovery)
    SELECT value,'congestion-move',1,?,?,?,? FROM json_each(?)
    WHERE NOT EXISTS(SELECT 1 FROM airport_history_v1 WHERE day IN (?,?))`)
    .bind(marker.sha,marker.payload,checkDay(),bookmark,JSON.stringify([slot,partition]),slot,partition).run();
  if(lock.success && lock.meta?.changes===0) return {...report,status:'ALREADY_CLAIMED'};
  invariant(lock.success && lock.meta?.changes===2 && lock.meta.rows_written!<=10);
  const evidence=await readHistory(archive,'congestion-move',partition);
  invariant(evidence?.raw===marker.raw && evidence.recovery===bookmark);
  invariant((await readHistory(archive,role,'congestion/'+first))?.raw===candidate.data.raw);
  measured(primary,archive);
  const fields=columns.map((c,i)=>'a.'+c+" IS json_extract(j.value,'$["+i+"]')").join(' AND ');
  const sql=`DELETE FROM airport_congestion WHERE rowid IN (
    SELECT a.rowid FROM json_each(?) j CROSS JOIN airport_congestion a
    WHERE a.id=json_extract(j.value,'$[${columns.indexOf('id')}]') AND ${fields}
      AND EXISTS(SELECT 1 FROM airport_congestion b INDEXED BY airport_congestion_observed_unique
        WHERE b.source_id=a.source_id AND b.terminal=a.terminal AND b.zone=a.zone AND b.observed_at>=?)
      AND (SELECT c.retrieved_at FROM airport_congestion c INDEXED BY airport_congestion_terminal_observed_idx
        WHERE c.terminal=a.terminal AND c.observed_at>=? ORDER BY c.observed_at DESC LIMIT 1)>a.retrieved_at
    )`;
  const parts=[];
  for(let i=0;i<candidate.data.values.length;i+=50)parts.push(primary.prepare(sql).bind(JSON.stringify(candidate.data.values.slice(i,i+50)),shiftKstDay(first,1),shiftKstDay(first,1)));
  checkDay();
  const result=await primary.batch(parts);
  invariant(result.length===parts.length && result.every(r=>r.success && Number.isSafeInteger(r.meta?.changes) && Number.isSafeInteger(r.meta?.rows_written)));
  const moved=result.reduce((n,r)=>n+r.meta!.changes!,0);
  invariant(moved<=candidate.data.values.length && result.reduce((n,r)=>n+r.meta!.rows_written!,0)<=candidate.data.values.length*5);
  measured(primary,archive);
  return {...report,status:moved===candidate.n?'MOVED':'PARTIAL_RETAINED',moved};
}
