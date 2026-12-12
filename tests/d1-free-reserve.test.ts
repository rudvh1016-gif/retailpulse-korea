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
