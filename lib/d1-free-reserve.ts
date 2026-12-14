// Provisioning does not change the account entitlement or route a live reader.
// The only permitted mutations are CREATEs of these three empty D1 databases.
import { setTimeout as sleep } from 'node:timers/promises';
import { D1_FREE_PLANNING_LIMITS } from './storage-inventory';

export const historyStores = {
  flights: 'retailpulse-korea-history-flights',
  passengerForecast: 'retailpulse-korea-history-passengers',
  weather: 'retailpulse-korea-history-weather',
} as const;
export type HistoryRole = keyof typeof historyStores;
type Entry = { name: string; uuid: string; file_size: number };
const roles = Object.keys(historyStores) as HistoryRole[];
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const validBytes = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const { accountBytes, perDatabaseBytes } = D1_FREE_PLANNING_LIMITS;
const maxDatabases = 10;

export function verifiedInventory(body: unknown, primary: string, overflow: string) {
  const response = body as { success?: boolean; result?: Entry[]; result_info?: { total_count?: number; total_pages?: number } };
  const list = response?.result;
  const info = response?.result_info;
  if (response?.success !== true || !Array.isArray(list) || list.length > maxDatabases ||
      (info?.total_count !== undefined && info.total_count !== list.length) ||
      (info?.total_pages !== undefined && info.total_pages !== 1) ||
      list.some(e => !e || typeof e.name !== 'string' || !e.name || !uuid.test(e.uuid) || !validBytes(e.file_size)) ||
      new Set(list.map(e => e.uuid)).size !== list.length || new Set(list.map(e => e.name)).size !== list.length ||
      primary === overflow || !list.some(e => e.uuid === primary && e.name === 'retailpulse-korea-production') ||
      !list.some(e => e.uuid === overflow && e.name === 'retailpulse-korea-production-overflow')) {
    throw Error('RESERVE_INVENTORY_UNVERIFIED');
  }
  const used = list.reduce((total, e) => total + e.file_size, 0);
  const available = maxDatabases - list.length;
  const missing = roles.filter(role => !list.some(e => e.name === historyStores[role]));
  const creatable = used < accountBytes * 0.85 ? missing.slice(0, available) : [];
  return { list, used, creatable };
}

type Operations = {
  list(): Promise<unknown>;
  create(name: string): Promise<unknown>;
  probe(databaseId: string): Promise<number>;
  wait?(milliseconds: number): Promise<void>;
};

export async function prepareHistoryStores(ops: Operations, primary: string, overflow: string, apply: boolean) {
  const snapshot = async () => verifiedInventory(await ops.list(), primary, overflow);
  let inventory = await snapshot();
  const created: HistoryRole[] = [];
  let metadataRetries = 0;
  if (apply) {
    for (const role of roles) {
      if (!inventory.creatable.includes(role)) continue;
      const name = historyStores[role];
      // Never retry an ambiguous mutation. Re-read the entire account after
      // each success, and require the exact new name/UUID pair before proceeding.
      const res = await ops.create(name) as { success?: boolean; result?: Partial<Entry> };
      const id = res?.result?.uuid;
      if (!res?.success || res.result?.name !== name || !id || !uuid.test(id) || inventory.list.some(e => e.uuid === id)) {
        throw Error('RESERVE_CREATION_UNVERIFIED');
      }
      // A successful CREATE can precede a usable list response. Poll only
      // GET, never POST. A changed pre-existing identity fails immediately.
      let confirmed: typeof inventory | undefined;
      for (const delay of [0, 2000, 5000, 10000, 20000]) {
        if (delay) {
          metadataRetries++;
          await (ops.wait ?? sleep)(delay);
        }
        let next: typeof inventory;
        try {
          next = await snapshot();
        } catch (error) {
          if (error instanceof Error && error.message === 'RESERVE_INVENTORY_UNVERIFIED') continue;
          throw error;
        }
        if (inventory.list.some(e => !next.list.some(other => other.uuid === e.uuid && other.name === e.name))) {
          throw Error('RESERVE_CONFIRMATION_UNVERIFIED');
        }
        if (next.list.length === inventory.list.length) continue;
        if (next.list.length !== inventory.list.length + 1 || !next.list.some(e => e.name === name && e.uuid === id)) {
          throw Error('RESERVE_CONFIRMATION_UNVERIFIED');
        }
        confirmed = next;
        break;
      }
      if (!confirmed) throw Error('RESERVE_CONFIRMATION_UNVERIFIED');
      inventory = confirmed;
      created.push(role);
    }
  }
  const checked = [];
  for (const role of roles) {
    const entry = inventory.list.find(e => e.name === historyStores[role]);
    if (!entry) continue;
    const size = await ops.probe(entry.uuid);
    if (!validBytes(size)) throw Error('RESERVE_SIZE_UNVERIFIED');
    checked.push({ role, usedBytes: size, freeBytes: Math.max(0, perDatabaseBytes - size) });
  }
  // Only aggregate account counts and our own role labels are safe for public logs.
  return {
    databaseCount: inventory.list.length, accountBytes, usedBytes: inventory.used,
    unallocatedSlots: maxDatabases - inventory.list.length, eligible: inventory.creatable,
    created, checked, metadataRetries, verifiedReserveBytes: Math.max(0, Math.min(accountBytes - inventory.used,
      checked.reduce((n, e) => n + e.freeBytes, 0))),
  };
}
