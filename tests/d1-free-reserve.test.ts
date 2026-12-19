import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareHistoryStores, verifiedInventory, historyStores } from '../lib/d1-free-reserve';

const uuid = (index: number) => '12345678-abcd-1234-5678-' + String(index).padStart(12, '0');
function fixture(n = 7) {
  const list = Array.from({ length: n }, (_, i) => ({
    name: ['retailpulse-korea-production', 'retailpulse-korea-production-overflow'][i] ?? 'private-account-db-' + i,
    uuid: uuid(i), file_size: 10_000,
  }));
  const ops = {
    list: async () => ({ success: true, result: list.slice(), result_info: { total_count: list.length } }),
    wait: async () => {},
    create: async (name: string) => {
      const result = { name, uuid: uuid(list.length), file_size: 4096 };
      list.push(result);
      return { success: true, result };
    },
    probe: async (id: string) => {
      assert.ok(list.slice(n).some(entry => entry.uuid === id));
      return 8192;
    },
  };
  return { list, ops, run: (apply: boolean) => prepareHistoryStores(ops, uuid(0), uuid(1), apply) };
}

test('read-only inventory, provisioning, verification and repeated use preserve non-targets', async () => {
  const { list, run } = fixture();
  assert.equal((await run(false)).verifiedReserveBytes, 0);
  assert.equal(list.length, 7);
  const result = await run(true);
  assert.deepEqual(result.created, Object.keys(historyStores));
  assert.equal(list.length, 10);
  assert.equal(result.verifiedReserveBytes, 3 * (500_000_000 - 8192));
  assert.doesNotMatch(JSON.stringify(result), /private-account-db|12345678-abcd/);
  assert.deepEqual((await run(true)).created, []);
  assert.equal((await run(false)).checked.length, 3);
});

test('one slot never becomes two, and protection thresholds block new resources', async () => {
  const { run } = fixture(9);
  assert.deepEqual((await run(true)).created, ['flights']);
  const busy = fixture(9);
  busy.list.forEach(entry => { entry.file_size = 490_000_000; });
  assert.deepEqual((await busy.run(true)).created, []);
  assert.equal((await fixture(10).run(true)).checked.length, 0);
});

test('incomplete, unmeasured or foreign inventories and ambiguous creation fail closed', async () => {
  const { list, ops, run } = fixture();
  const snapshot = await ops.list();
  for (const body of [{ ...snapshot, result_info: { total_count: 8 } }, { ...snapshot, result: list.slice(1) },
    { ...snapshot, result: [...list.slice(1), list[1]] }, { ...snapshot, result: [...list.slice(1), { ...list[0], file_size: null }] }]) {
    assert.throws(() => verifiedInventory(body, uuid(0), uuid(1)), /INVENTORY_UNVERIFIED/);
  }
  ops.create = async () => ({ success: true, result: list[0] });
  await assert.rejects(run(true), /CREATION_UNVERIFIED/);
  assert.equal(list.length, 7);
  ops.create = async name => ({ success: true, result: { ...list[0], uuid: uuid(7), name } });
  await assert.rejects(run(true), /CONFIRMATION_UNVERIFIED/);
  assert.equal(list.length, 7);
});

test('delayed D1 inventory retries only GET and confirms each new database before creating another', async () => {
  const { list, ops, run } = fixture();
  const snapshot = ops.list, create = ops.create;
  let posts = 0, reads = 0;
  ops.create = async name => { posts++; reads = 0; return create(name); };
  ops.list = async () => {
    const body = await snapshot();
    if (posts && ++reads === 1) {
      body.result.pop();
      body.result_info.total_count--;
    } else if (posts && reads === 2) {
      body.result[body.result.length-1] = { ...list.at(-1)!, file_size: NaN };
    }
    return body;
  };
  const report = await run(true);
  assert.equal(report.metadataRetries,6);
  assert.equal(report.checked.length,3);
  assert.equal(posts,3);
});

test('an ambiguous CREATE response or permanent inconsistent listing never leads to another POST', async () => {
  const {ops, run} = fixture();
  let posts = 0;
  const create = ops.create, snapshot = ops.list;
  ops.create = async name => { posts++; return create(name); };
  ops.list = async () => {
    const result = await snapshot();
    if (posts) result.result_info.total_count++;
    return result;
  };
  await assert.rejects(run(true),/CONFIRMATION_UNVERIFIED/);
  assert.equal(posts,1);
});

test('only bound and provisioned stores can be queried, including on partial failures', async () => {
  const { inspectRoles, maintenanceLimits } = await import('../lib/d1-maintenance-guard');
  const { ops, run } = fixture();
  await run(true);
  const inventory = verifiedInventory(await ops.list(), uuid(0), uuid(1));
  const queried: string[] = [];
  const report = await inspectRoles(inventory, uuid(0), uuid(1), async id => {
    queried.push(id);
    if (id === uuid(8)) throw Error('private-account-db');
    return { bytes: 480_000_000 };
  });
  assert.deepEqual(queried, [0,1,7,8,9].map(uuid));
  assert.equal(report.length, 10);
  assert.equal(report[0].level, 'EMERGENCY');
  assert.equal(report[8].connection, 'UNVERIFIED');
  assert.doesNotMatch(JSON.stringify(report), /private-account-db|12345678-abcd/);
  const low = { rowsRead: 1, rowsWritten: 0 };
  assert.equal(maintenanceLimits(null, 0).allowCopies, false);
  assert.equal(maintenanceLimits(low, 3_990_000_001).allowCopies, false);
  assert.equal(maintenanceLimits(low, 3_990_000_000).allowCopies, true);
  assert.equal(maintenanceLimits({ ...low, rowsRead: 4_250_000 }, 0).allowCopies, false);
  assert.equal(maintenanceLimits({ ...low, rowsWritten: 70_000 }, 0).writes, 'NOTICE');
  assert.equal(maintenanceLimits({ ...low, rowsWritten: 95_000 }, 0).writes, 'EMERGENCY');
});

test('A4 test stores are isolated even after schema confirmation and near matches receive no SQL', async () => {
  const { inspectIsolation } = await import('../lib/d1-maintenance-guard');
  const { list, ops } = fixture();
  list[2].name = 'retailpulse-korea-a4-verification-primary';
  list[3].name = 'retailpulse-korea-a4-verification-overflow';
  list[4].name = 'retailpulse-korea-a4-verification-primary-copy';
  list[5].name = 'retailpulse-korea-staging';
  const inventory = verifiedInventory(await ops.list(), uuid(0), uuid(1));
  const calls: string[] = [];
  const report = await inspectIsolation(inventory, async id => {
    calls.push(id);
    if (id === uuid(2)) throw Error('private-account-db');
    return ['a4_generation'];
  });
  assert.deepEqual(calls,[uuid(2),uuid(3)]);
  assert.deepEqual(report.map(r=>r.state),['UNVERIFIED','SCHEMA_MATCH','NOT_PROBED','NOT_PROBED','NOT_PROBED']);
  assert.doesNotMatch(JSON.stringify(report), /private-account-db|12345678-abcd|retailpulse-korea/);
});

test('opt-in catalog checks cannot assign a project-labelled database to a history role', async () => {
  const { inspectIsolation } = await import('../lib/d1-maintenance-guard');
  const { list, ops } = fixture();
  list[2].name = 'koretail-preview-private';
  list[3].name = 'retailpulse-korea-analytics-private';
  list[4].name = 'other-koretail';
  list[5].name = 'retailpulse-korea-a4-verification-copy';
  const inventory = verifiedInventory(await ops.list(),uuid(0),uuid(1));
  const calls:string[] = [];
  const report = await inspectIsolation(inventory,async () => [],async id => {
    calls.push(id);
    if (id === uuid(3)) throw Error('sensitive');
    return 'NO_APP_TABLES';
  });
  assert.deepEqual(calls,[uuid(2),uuid(3)]);
  assert.deepEqual(report.map(r=>r.state),['NO_APP_TABLES','UNVERIFIED','NOT_PROBED','NOT_PROBED','NOT_PROBED']);
  assert.doesNotMatch(JSON.stringify(report), /private|sensitive|12345678-abcd|retailpulse-korea/);
});

test('account headroom never hides pressure on a single role or counts unrelated space as archive reserve', async () => {
  const { storageSplit, inspectRoles } = await import('../lib/d1-maintenance-guard');
  const { list, ops, run } = fixture();
  await run(true);
  list[0].file_size = 466_640_896;
  list[1].file_size = 34_668_544;
  list[7].file_size = 5_197_824;
  list[8].file_size = 1_499_136;
  list[9].file_size = 1_880_064;
  const inventory = verifiedInventory(await ops.list(), uuid(0), uuid(1));
  const report = storageSplit(inventory, uuid(0), uuid(1));
  assert.equal(report.databaseCount, 10);
  assert.equal(report.stores.length, 5);
  assert.equal(report.unassignedCount, 5);
  assert.equal(report.unassignedBytes, 50_000);
  const { storageSummary } = await import('../scripts/d1-storage-summary');
  const summary = storageSummary(report);
  assert.match(summary, /주 저장소[^|]*\| 466.64 \| 93.33% \| 33.36 MB \| PROTECT/);
  assert.match(summary, /운영 배정 제외 5개/);
  assert.doesNotMatch(summary, /private-account-db|12345678-abcd/);
  assert.equal(report.stores[0].level, 'PROTECT');
  assert.equal(report.stores[0].remainingBytes, 33_359_104);
  assert.equal(report.stores[0].fillPercent, 93.33);
  assert.equal(report.largest?.role, 'primary');
  assert.equal(report.largest?.accountSharePercent, 91.51);
  assert.equal(report.archiveHeadroomBytes, 1_251_422_976);
  assert.equal(report.belowArchiveReserve, false);
  assert.doesNotMatch(JSON.stringify(report), /private-account-db|12345678-abcd/);
  list[7].file_size = 418_000_000;
  const busy = verifiedInventory(await ops.list(), uuid(0), uuid(1));
  const next = storageSplit(busy, uuid(0), uuid(1));
  assert.equal(next.stores.find(r => r.role === 'flights')?.archiveStop, true);
  assert.equal(next.belowArchiveReserve, true);
  const rows = await inspectRoles(busy, uuid(0), uuid(1), async () => ({ bytes: 10_000 }));
  assert.equal(rows[0].level, 'PROTECT', 'a lower probe cannot erase a list warning');
});

test('missing archive roles and unassigned databases never grant extra reserve', async () => {
  const { storageSplit } = await import('../lib/d1-maintenance-guard');
  const { list, ops } = fixture();
  list[2].file_size = 480_000_000;
  const report = storageSplit(verifiedInventory(await ops.list(), uuid(0), uuid(1)), uuid(0), uuid(1));
  assert.equal(report.archiveHeadroomBytes, 0);
  assert.equal(report.belowArchiveReserve, true);
  assert.equal(report.unassignedLevel, 'EMERGENCY');
  assert.equal(report.stores.length, 2);
});
