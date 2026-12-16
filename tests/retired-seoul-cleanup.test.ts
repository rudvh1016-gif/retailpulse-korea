import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { applySeoulCleanup, planSeoulCleanup, seoulDailyAllowance, seoulCleanupSkipReason } from '../lib/retired-seoul-cleanup';
import { seoulCleanupSummary } from '../scripts/retired-seoul-cleanup-summary';

function fixture(size?: number, writeFactor = 1) {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync('drizzle').filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync('drizzle/' + file, 'utf8'));
  }
  const db = new CloudflareD1RestDatabase('test', 'isolated', 'test', async (_url, init) => {
    const { batch } = JSON.parse(String(init?.body)) as { batch: { sql: string; params: (string | number)[] }[] };
    sqlite.exec('BEGIN');
    try {
      const result = batch.map(({ sql, params }) => {
        const results = sqlite.prepare(sql).all(...params);
        const mutates = /^(INSERT|DELETE) /i.test(sql);
        const changes = mutates ? Number(sqlite.prepare('SELECT changes() AS n').get()?.n) : 0;
        return { results, success: true, meta: { changes, rows_written: changes * writeFactor, rows_read: results.length, size_after: size } };
      });
      sqlite.exec('COMMIT');
      return Response.json({ result, success: true });
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  });
  return { sqlite, db };
}

test('cleanup allowance is account-wide, leaves operating reserve, and fails closed on missing evidence', () => {
  assert.equal(seoulDailyAllowance(null), 0);
  assert.equal(seoulDailyAllowance({ rowsRead: 3_500_001, rowsWritten: 0 }), 0);
  assert.equal(seoulDailyAllowance({ rowsRead: 900_000, rowsWritten: 4_000 }), 40_000);
  assert.equal(seoulDailyAllowance({ rowsRead: 100, rowsWritten: 69_975 }), 25);
  assert.equal(seoulDailyAllowance({ rowsRead: 100, rowsWritten: 70_000 }), 0);
});

test('operator summary distinguishes logical deletes, billed writes, net bytes, and residual samples', () => {
  const summary = seoulCleanupSummary({
    utcDay: '2026-11-23', reason: 'PROCESSED',
    usage: { rowsRead: 201223, rowsWritten: 169 }, allowance: 8000,
    result: { deleted: 1581, rowsWritten: 1583 },
    before: [{ binding: 'DB', usedBytes: 475037696 }, { binding: 'A4_OVERFLOW_DB', usedBytes: 3612672 }],
    after: [{ binding: 'DB', usedBytes: 474017792 }, { binding: 'A4_OVERFLOW_DB', usedBytes: 3612672 }],
    remaining: [{ table: 'seoul_realtime_forecast', sampledRows: 1 }],
  });
  assert.match(summary, /논리 삭제.*1,581/);
  assert.match(summary, /D1 쓰기.*1,583/);
  assert.match(summary, /201,223.*169/);
  assert.match(summary, /Primary.*475,037,696.*474,017,792.*1,019,904/);
  assert.match(summary, /Overflow.*3,612,672.*3,612,672.*0/);
  assert.match(summary, /seoul_realtime_forecast.*1/);
});

test('operator summary preserves unavailable usage, storage, and post-run evidence as unknown', () => {
  const summary = seoulCleanupSummary({ utcDay: '2026-11-23', reason: 'ACCOUNT_USAGE_UNAVAILABLE', allowance: 0 });
  assert.match(summary, /계정 전체 사용량 미확인/);
  assert.match(summary, /논리 삭제.*미확인/);
  assert.match(summary, /Primary.*미확인/);
  assert.match(summary, /남은 표본.*미확인/);
});

test('operator reasons distinguish scheduling, unavailable usage and quota reserves', () => {
  const allowed = { retired: true, enabled: true, scheduled: true, usage: { rowsRead: 100, rowsWritten: 0 } };
  assert.equal(seoulCleanupSkipReason({ ...allowed, scheduled: false }), 'NOT_SCHEDULED');
  assert.equal(seoulCleanupSkipReason({ ...allowed, usage: null }), 'ACCOUNT_USAGE_UNAVAILABLE');
  assert.equal(seoulCleanupSkipReason({ ...allowed, usage: { rowsRead: 3_500_001, rowsWritten: 0 } }), 'ACCOUNT_READ_RESERVE');
  assert.equal(seoulCleanupSkipReason({ ...allowed, usage: { rowsRead: 100, rowsWritten: 70_000 } }), 'ACCOUNT_WRITE_RESERVE');
});

test('real migration schema retains shared airport data and resumes at most once per UTC day', async () => {
  const { sqlite, db } = fixture();
  const seed = sqlite.prepare("INSERT INTO seoul_context VALUES (?, ?, ?, '{}', 'h')");
  for (let i = 0; i < 40; i++) seed.run(i < 20 ? 'hongdae' : 'myeongdong', String(i), String(i));
  sqlite.exec("INSERT INTO area_data_coverage VALUES ('hongdae','0','{}'),('airport','0','{}')");
  const dryRun = await planSeoulCleanup(db, 0);
  assert.deepEqual(dryRun.inventory.map(x => x.table), ['seoul_context', 'area_data_coverage']);
  assert.equal(dryRun.plans.length, 0);

  const { plans } = await planSeoulCleanup(db, 46);
  assert.equal(plans[0]?.planned, 10);
  const first = await applySeoulCleanup(db, '2026-11-22', 'first', 'bookmark', plans, 46);
  assert.equal(first.deleted, 10);
  const appliedUsage = db.usageSnapshot().rowsWritten;
  assert.deepEqual((await planSeoulCleanup(db, 0)).inventory, [
    { table: 'seoul_context', sampledRows: 1 }, { table: 'area_data_coverage', sampledRows: 1 },
  ]);
  assert.equal(db.usageSnapshot().rowsWritten, appliedUsage);
  assert.equal((await applySeoulCleanup(db, '2026-11-22', 'duplicate', 'bookmark', plans, 46)).deleted, 0);
  assert.equal((await applySeoulCleanup(db, '2026-11-23', 'next', 'bookmark', plans, 46)).deleted, 0);

  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM seoul_context").get()?.n, 30);
  // A new day plans the remaining rowids, including only retired shared-area keys.
  const resumed = await planSeoulCleanup(db, 8000);
  await applySeoulCleanup(db, '2026-11-24', 'fresh', 'bookmark', resumed.plans, 8000);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM seoul_context").get()?.n, 0);
  assert.deepEqual(sqlite.prepare('SELECT area FROM area_data_coverage').all().map(row => row.area), ['airport']);
  sqlite.close();
});

test('a new delete trigger stops cleanup before touching any historical records', async () => {
  const { sqlite, db } = fixture();
  sqlite.exec("CREATE TRIGGER protected_seoul BEFORE DELETE ON seoul_context BEGIN SELECT RAISE(ABORT, 'protected'); END;");
  await assert.rejects(planSeoulCleanup(db, 8000), /SEOUL_SCOPE_UNVERIFIED/);
  assert.equal(db.usageSnapshot().rowsWritten, 0);
  sqlite.close();
});

test('old daily claim and new supplemental claim cannot overspend on retries or stale analytics', async () => {
  const { sqlite, db } = fixture();
  sqlite.exec(`WITH RECURSIVE seed(i) AS (VALUES (1) UNION ALL SELECT i+1 FROM seed WHERE i<20000)
    INSERT INTO seoul_context SELECT 'hongdae', CAST(i AS TEXT), CAST(i AS TEXT), '{}', 'h' FROM seed;`);
  const day = '2026-12-12';
  const allowance = seoulDailyAllowance({ rowsRead: 100, rowsWritten: 24_000 });
  const first = await planSeoulCleanup(db, 8000);
  await applySeoulCleanup(db, day, 'prior', 'old', first.plans, 8000);
  const extra = await planSeoulCleanup(db, allowance - 8000);
  assert.ok(extra.plans[0].planned > 1500);
  assert.ok(extra.plans.reduce((sum, p) => sum + p.writeBound, 16) <= 32_000);
  const apply = (dayKey: string, id: string, cap = 32000) =>
    applySeoulCleanup(db, dayKey, id, 'new', extra.plans, cap, 'additional');
  await assert.rejects(apply(day, 'excess', 32_001), /SEOUL_WRITE_BUDGET/);
  await assert.rejects(applySeoulCleanup(db, day, 'bad', 'new', first.plans, 8001), /SEOUL_WRITE_BUDGET/);
  assert.equal((await apply('2026-12-13', 'no-base')).deleted, 0);
  assert.equal((await apply(day, 'extra')).deleted, extra.plans[0].planned);
  const retry = await planSeoulCleanup(db, 32000);
  for (const id of ['extra', 'repeat']) {
    assert.equal((await applySeoulCleanup(db, day, id, 'new', retry.plans, 32000, 'additional')).deleted, 0);
  }
  assert.deepEqual(sqlite.prepare("SELECT recovery_bookmark FROM retired_seoul_cleanup_days ORDER BY day").all().map(r => r.recovery_bookmark), ['old', 'new']);
  sqlite.close();
});

test('a ledger trigger cannot amplify a daily claim outside the cleanup allowance', async () => {
  const { sqlite, db } = fixture();
  sqlite.exec("CREATE TRIGGER unexpected AFTER INSERT ON retired_seoul_cleanup_days BEGIN SELECT 1; END;");
  await assert.rejects(planSeoulCleanup(db, 8000), /SEOUL_SCOPE_UNVERIFIED/);
  assert.equal(db.usageSnapshot().rowsWritten, 0);
  sqlite.close();
});

async function emergencyFixture(size?: number, factor = 1, mixed = false) {
  const {sqlite, db} = fixture(size, factor);
  sqlite.exec(`WITH RECURSIVE seed(i) AS (VALUES (1) UNION ALL SELECT i+1 FROM seed WHERE i<20000)
    INSERT INTO seoul_realtime_forecast SELECT CAST(i AS TEXT),'s','hongdae','issued',CAST(i AS TEXT),
      1,'label',0,1,'retrieved','v','ok','h' FROM seed;
    INSERT INTO area_data_coverage VALUES ('airport','0','{}');`);
  if (mixed) sqlite.exec(`INSERT INTO area_data_coverage VALUES
    ('hongdae','0','{}'),('myeongdong','0','{}'),('seongsu','0','{}'),('itaewon','0','{}')`);
  const day = '2026-12-15';
  const base = await planSeoulCleanup(db, 8000);
  await applySeoulCleanup(db,day,'daily','base',base.plans,8000);
  const {plans} = await planSeoulCleanup(db,32000);
  const original = plans[0].planned;
  const apply = (follow?: Parameters<typeof applySeoulCleanup>[7]) =>
    applySeoulCleanup(db,day,'daily','second',plans,32000,'additional',follow);
  return {sqlite,db,apply,original};
}

const followUp = {
  usage: async () => ({rowsRead: 1_000_000, rowsWritten: 10_000}),
  bookmark: async () => 'fresh',
};

test('emergency cleanup reuses only measured spare writes inside one freshly claimed additional slot', async () => {
  const {sqlite,db,apply,original} = await emergencyFixture(485_000_000);
  const result = await apply(followUp);
  assert.equal(original,6396);
  assert.ok(result.deleted > original);
  assert.equal(result.rowsWritten, result.deleted + 2);
  assert.ok(result.rowsWritten <= 32000 && db.usageSnapshot().rowsWritten <= 40000);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM area_data_coverage').get()?.n,1);
  assert.deepEqual(sqlite.prepare('SELECT recovery_bookmark FROM retired_seoul_cleanup_days ORDER BY day').all()
    .map(r=>r.recovery_bookmark),['base','second','fresh']);
  assert.equal((await apply(followUp)).deleted,0);
  sqlite.close();
});

test('no extra clearance on manual runs, missing/normal storage, depleted quota or a previous claim', async () => {
  for (const [size, usage] of [
    [undefined, followUp.usage], [474_999_999, followUp.usage], [500_000_000, followUp.usage],
    [485_000_000, async () => null],
    [485_000_000, async () => ({rowsRead: 3_000_000, rowsWritten: 100})],
    [485_000_000, async () => ({rowsRead: 100, rowsWritten: 35_000})],
  ] as const) {
    const {sqlite,apply,original} = await emergencyFixture(size);
    const result = await apply({usage, bookmark: async () => assert.fail('no new bookmark expected')});
    assert.equal(result.deleted,original);
    assert.equal((await apply(followUp)).deleted,0);
    sqlite.close();
  }
  const {sqlite,apply,original} = await emergencyFixture(485_000_000);
  assert.equal((await apply()).deleted,original);
  assert.equal((await apply(followUp)).deleted,0);
  sqlite.close();
});

test('index amplification and ledger pruning are billed before planning the last forecast batch', async () => {
  const {sqlite,db,apply,original} = await emergencyFixture(475_000_000,4);
  sqlite.exec("INSERT INTO retired_seoul_cleanup_days VALUES ('2026-10-01','old','previous')");
  const result = await apply({...followUp,usage:async()=>({rowsRead:500,rowsWritten:0})});
  const firstCost = (original + 2) * 4;
  assert.equal(result.deleted,original + Math.floor((32000 - firstCost - 16) / 5));
  assert.ok(result.rowsWritten <= 32000 && db.usageSnapshot().rowsWritten <= 40000);
  sqlite.close();
});

test('an interrupted recovery check cannot be replayed and a lost parent claim blocks the extra delete', async () => {
  const first = await emergencyFixture(485_000_000);
  await assert.rejects(first.apply({...followUp, bookmark:async()=>''}),/SEOUL_CLAIM_UNVERIFIED/);
  assert.equal((await first.apply(followUp)).deleted,0);
  assert.equal(first.sqlite.prepare('SELECT COUNT(*) AS n FROM retired_seoul_cleanup_days').get()?.n,2);
  first.sqlite.close();
  const {sqlite,apply,original} = await emergencyFixture(485_000_000);
  const result = await apply({...followUp, bookmark:async()=>{
    sqlite.exec("UPDATE retired_seoul_cleanup_days SET run_id='other' WHERE day LIKE '%/additional'");
    return 'fresh';
  }});
  assert.equal(result.deleted,original);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM retired_seoul_cleanup_days').get()?.n,2);
  sqlite.close();
});

test('a mixed plan spends its emergency remainder exclusively on the retired forecast backlog', async () => {
  const {sqlite,apply,original} = await emergencyFixture(485_000_000,1,true);
  const result = await apply(followUp);
  assert.equal(result.deleted,original + 1 + Math.floor((39_500 - 10_000 - 7996 - 16) / 5));
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM area_data_coverage').get()?.n,3);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM area_data_coverage WHERE area='airport'").get()?.n,1);
  sqlite.close();
});

test('emergency storage follow-up uses physical bytes even after a successful cleanup', () => {
  const summary = (usedBytes:number|null) => seoulCleanupSummary({
    utcDay:'2026-12-16',reason:'PROCESSED',result:{deleted:13111,rowsWritten:13118},
    before:[{binding:'DB',usedBytes:482652160}],after:[{binding:'DB',usedBytes},{binding:'A4_OVERFLOW_DB',usedBytes:10}],
  });
  assert.match(summary(475926528), /EMERGENCY.*24,073,472.*25,926,528/);
  assert.match(summary(482652160), /공간 확보 미확인/);
  assert.match(summary(null), /주 DB.*미확인/);
  assert.doesNotMatch(summary(449000000), /EMERGENCY|공간 확보 미확인/);
});
