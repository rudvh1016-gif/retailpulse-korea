import { due, validPlan, type AlertPlan } from './shift-alerts';
import { kstDayOf, shiftKstDay } from './kst';
export type Device = { endpoint: string; keys: { p256dh: string; auth: string } };
export type PrivatePlan = { device: Device; plan: AlertPlan };
export type SenderStore = Pick<D1Database, 'prepare'>;
export type PushEnv = {
  SHIFT_PUSH_DB?: SenderStore;
  SHIFT_PUSH_ENABLED?: string;
  SHIFT_PUSH_KEY?: string;
  SHIFT_PUSH_PUBLIC?: string;
  SHIFT_PUSH_LIMIT?: { limit: (v: { key: string }) => Promise<{ success: boolean }> };
};
const encoder = new TextEncoder();
export const encode = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
export const decode = (s: string) =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (x) => x.charCodeAt(0));
async function digest(value: string) {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}
async function key(secret: string) {
  return crypto.subtle.importKey('raw', decode(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(value: PrivatePlan, secret: string, id: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(id) },
    await key(secret),
    encoder.encode(JSON.stringify(value)),
  );
  return encode(iv) + '.' + encode(new Uint8Array(cipher));
}
export async function reveal(value: string, secret: string, id: string): Promise<PrivatePlan> {
  const [nonce, data] = value.split('.');
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(nonce), additionalData: encoder.encode(id) },
    await key(secret),
    decode(data),
  );
  return JSON.parse(new TextDecoder().decode(bytes));
}
export function knownProvider(url: string) {
  try {
    const u = new URL(url);
    return (
      url.length <= 1800 &&
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.search &&
      !u.hash &&
      u.href === url &&
      /^\/[A-Za-z0-9._~:/=-]{8,}$/.test(u.pathname) &&
      ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(u.hostname)
    );
  } catch {
    return false;
  }
}
function reply(status: number, state: string, key?: string) {
  return Response.json(
    { state, key },
    { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
  );
}
async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error('empty');
  const bytes = new Uint8Array(4096);
  let pos = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    if (pos + next.value.length > bytes.length) {
      await reader.cancel();
      throw Error('size');
    }
    bytes.set(next.value, pos);
    pos += next.value.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, pos)));
}
export async function subscriptions(request: Request, env: PushEnv, now = Date.now()) {
  const { SHIFT_PUSH_DB: db, SHIFT_PUSH_PUBLIC: pub, SHIFT_PUSH_KEY: secret, SHIFT_PUSH_LIMIT: limit } = env;
  if (!db || !secret || !limit || !pub || !/^[\w-]{87}$/.test(pub) || !/^[\w-]{43}$/.test(secret))
    return reply(503, 'off');
  const url = new URL(request.url);
  const active = env.SHIFT_PUSH_ENABLED === 'approved';
  if (url.search || url.origin !== 'https://koretaildata.com') return reply(403, 'blocked');
  if (request.method === 'GET') return active ? reply(200, 'ready', pub) : reply(503, 'off');
  if (
    !['POST', 'DELETE', 'PATCH'].includes(request.method) ||
    request.headers.get('Origin') !== url.origin ||
    request.headers.get('content-type') !== 'application/json'
  )
    return reply(403, 'blocked');
  try {
    const addr = request.headers.get('CF-Connecting-IP');
    if (
      !addr ||
      !(await limit.limit({ key: await digest(addr) })).success ||
      !(await limit.limit({ key: 'shift-global' })).success
    )
      return reply(429, 'limited');
    const value = await readBody(request).catch(() => null);
    if (!value || typeof value.owner !== 'string' || !/^[\w-]{43}$/.test(value.owner))
      return reply(400, 'invalid');
    const id = await digest(value.owner);
    if (request.method === 'DELETE') {
      await db.prepare('DELETE FROM shift_opt_in WHERE owner=?').bind(id).run();
      return reply(200, 'off');
    }
    if (!active) return reply(503, 'off');
    const plan: AlertPlan = value.plan;
    const nowDay = kstDayOf(new Date(now).toISOString());
    if (!validPlan(plan) || plan.day > shiftKstDay(nowDay, 30) || due(plan) <= now) return reply(400, 'time');
    const { endpoint, keys } = value.device ?? {};
    if (
      typeof endpoint !== 'string' ||
      !knownProvider(endpoint) ||
      !keys ||
      !/^[\w-]{87}$/.test(keys.p256dh) ||
      !/^[\w-]{22}$/.test(keys.auth)
    )
      return reply(400, 'device');
    try {
      await crypto.subtle.importKey('raw', decode(keys.p256dh), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    } catch {
      return reply(400, 'device');
    }
    const device = { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
    const fingerprint = await digest(endpoint);
    const existing = await db
      .prepare('SELECT body,device FROM shift_opt_in WHERE owner=?')
      .bind(id)
      .first<{ body: string; device: string }>();
    // A verification after re-opening a tab must not resurrect a cancelled schedule or write unchanged data.
    if (existing) {
      const old = await reveal(existing.body, secret, id);
      if (
        existing.device === fingerprint &&
        JSON.stringify(old.device) === JSON.stringify(device) &&
        JSON.stringify(old.plan) === JSON.stringify(plan)
      )
        return reply(200, 'active');
    }
    if (request.method === 'PATCH') return reply(409, 'refresh');
    const payload = await seal({ plan, device }, secret, id);
    // Each new registration needs both a free slot and a unique endpoint.
    // Only the random device capability may renew it or cancel it.
    const saved = await db
      .prepare(
        'INSERT INTO shift_opt_in(owner,device,body,due,expires) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM shift_opt_in WHERE owner=?) OR (SELECT COUNT(*) FROM shift_opt_in)<100 ON CONFLICT(owner) DO UPDATE SET device=excluded.device,body=excluded.body,due=excluded.due,expires=excluded.expires RETURNING owner',
      )
      .bind(id, fingerprint, payload, due(plan), due(plan) + 2 * 86400000, id)
      .first();
    return saved ? reply(200, 'active') : reply(429, 'full');
  } catch {
    return reply(503, 'unavailable');
  }
}
