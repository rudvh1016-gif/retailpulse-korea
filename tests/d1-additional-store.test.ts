import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { readAdditionalHistory, verifyAdditionalStore } from '../lib/d1-additional-store';
import { additionalRoles, loadAdditionalRole } from '../lib/d1-additional-roles';
import { Miniflare } from './helpers/miniflare.mjs';

const entry={sourceDay:'2026-12-17',rows:[{id:'첫째',count:0,note:null},{id:'둘째',count:22,note:'KST'}]};
const table='kt_role_history_v1';

async function fixture(run:(db:CloudflareD1RestDatabase,local:D1Database)=>Promise<void>) {
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response()}}',
    compatibilityDate:'2026-05-22',d1Databases:['DB']});
  try {
    const local=await mf.getD1Database('DB') as unknown as D1Database;
    const db=new CloudflareD1RestDatabase('local','local','local',async (_url,init)=>{
      const {batch}=JSON.parse(String(init?.body)) as {batch:{sql:string;params:string[]}[]};
      const result=await local.batch(batch.map(({sql,params})=>local.prepare(sql).bind(...params)));
      return Response.json({success:true,result});
    });
    await run(db,local);
  } finally {await mf.dispose();}
}

test('local D1 bootstraps only by explicit copy, verifies recovery and detects corrections without rewriting',()=>fixture(async(db,local)=>{
  await local.prepare("CREATE TABLE unrelated(data TEXT)").run();
  await local.prepare("INSERT INTO unrelated VALUES('keep')").run();
  assert.equal((await verifyAdditionalStore(db,'routes',entry,false)).status,'DRY_RUN');
  assert.equal((await verifyAdditionalStore(db,'routes',entry,true,false)).status,'BOOTSTRAP_REQUIRED');
  assert.equal((await verifyAdditionalStore(db,'routes',{...entry,rows:[]},true)).status,'EMPTY');
  assert.equal(db.usageSnapshot().rowsWritten,0);
  assert.equal(await readAdditionalHistory(db,'routes',entry.sourceDay),null);
  const write=await verifyAdditionalStore(db,'routes',entry,true);
  assert.equal(write.status,'COPIED');
  assert.ok(write.writtenBytes>0 && write.writtenBytes===write.payloadBytes);
  assert.deepEqual(await readAdditionalHistory(db,'routes',entry.sourceDay),[...entry.rows].reverse());
  const writes=db.usageSnapshot().rowsWritten;
  assert.ok(writes>0 && writes<=32);
  assert.equal((await verifyAdditionalStore(db,'routes',entry,true,false)).status,'VERIFIED');
  assert.equal((await verifyAdditionalStore(db,'routes',{...entry,rows:[entry.rows[0]]},true)).status,'CORRECTION_REVIEW');
  for (const role of additionalRoles.slice(1)) await assert.rejects(verifyAdditionalStore(db,role,entry,true),/UNSAFE_SCHEMA/);
  assert.equal(db.usageSnapshot().rowsWritten,writes);
  assert.equal((await verifyAdditionalStore(db,'routes',{...entry,sourceDay:'2026-12-18'},true,false)).status,'COPIED');
  assert.equal(await local.prepare('SELECT data FROM unrelated').first('data'),'keep');
  await local.prepare(`UPDATE ${table} SET sha='bad'`).run();
  await assert.rejects(readAdditionalHistory(db,'routes',entry.sourceDay),/BAD_DIGEST/);
  await assert.rejects(verifyAdditionalStore(db,'routes',entry,true),/BAD_DIGEST/);
}));

test('local D1 rejects a foreign table, extra indexes, triggers and dependencies before writing',()=>fixture(async(db,local)=>{
  await local.prepare(`CREATE TABLE ${table}(day TEXT PRIMARY KEY NOT NULL)`).run();
  await assert.rejects(verifyAdditionalStore(db,'routes',entry,true),/UNSAFE_SCHEMA/);
  await local.prepare(`DROP TABLE ${table}`).run();
  await verifyAdditionalStore(db,'routes',entry,true);
  const writes=db.usageSnapshot().rowsWritten;
  for (const [type,ddl] of [
    ['INDEX',`CREATE INDEX other ON ${table}(owner)`],
    ['TRIGGER',`CREATE TRIGGER other AFTER INSERT ON ${table} BEGIN SELECT 1; END`],
    ['VIEW',`CREATE VIEW other AS SELECT day FROM ${table}`],
    ['TABLE',`CREATE TABLE other(ref TEXT REFERENCES ${table}(day))`],
  ]) {
    await local.prepare(ddl).run();
    await assert.rejects(verifyAdditionalStore(db,'routes',{...entry,sourceDay:'2026-12-18'},true),/UNSAFE_SCHEMA/);
    await local.prepare('DROP '+type+' other').run();
  }
  assert.equal(db.usageSnapshot().rowsWritten,writes);
}));

test('operational source seeks fit local D1 limits despite many allowlisted sources',()=>fixture(async(db,local)=>{
  await local.prepare('CREATE TABLE collector_runs(source_id TEXT,started_at TEXT,status TEXT,records_read INTEGER,records_written INTEGER)').run();
  await local.prepare('CREATE UNIQUE INDEX collector_source_start_unique ON collector_runs(source_id,started_at)').run();
  await local.prepare("INSERT INTO collector_runs VALUES('INCHEON_TRANSFER_FORECAST','2026-12-17','SUCCESS',8,1)").run();
  const source=await loadAdditionalRole(db,'operations','2026-12-19');
  assert.equal(source.rows.length,1);
  assert.equal(source.sourceDay,'2026-12-17');
  assert.ok(db.usageSnapshot().rowsRead<100);
}));
