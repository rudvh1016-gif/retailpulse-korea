/** Server-only sender. No scheduler is installed. The existing collection job
 * may call this with already collected, verified snapshots after approval. */
import { createECDH, createCipheriv, createPrivateKey, randomBytes, hkdfSync, sign } from 'node:crypto';
import {
  changes,
  due,
  scopeOf,
  validPlan,
  type AlertPlan,
  type Evidence,
  type Snapshot,
} from '../lib/shift-alerts';
import { shiftFacts, hourBands, peakOf } from '../lib/seller-shift';
import type { ShiftBriefingInput } from '../lib/shift-briefing';
import { kstDayOf } from '../lib/kst';
import { knownProvider, reveal, type SenderStore, type Device } from '../lib/shift-subscriptions';

export function collected(p: AlertPlan, source: ShiftBriefingInput): Snapshot | undefined {
  const { area } = shiftFacts(
    { ...source, terminal: p.terminal, side: null, hours: { open: time(p.start), close: time(p.end % 1440) } },
    p.zone,
  );
  if (!area || !source.flights?.retrievedAt) return;
  const peaks = peakOf(hourBands(area, p.start, p.end));
  return {
    day: source.day,
    scope: scopeOf(p),
    at: Date.parse(source.flights.retrievedAt),
    total: area.length,
    country: area.every((x) => x.country) ? area.filter((x) => x.country === p.country).length : null,
    peak: peaks.length === 1 ? peaks[0].start : null,
  };
}
function time(minute: number) {
  return [Math.floor(minute / 60), minute % 60].map((x) => String(x).padStart(2, '0')).join(':');
}

export type Vapid = { publicKey: string; privateKey: string; contact: string };
const b64 = (json: unknown) => Buffer.from(JSON.stringify(json)).toString('base64url');
/** RFC 8291 single aes128gcm record. Fresh ephemeral key and salt per request. */
export function encryptedPush(device: Device, data: string) {
  const ua = Buffer.from(device.keys.p256dh, 'base64url');
  const auth = Buffer.from(device.keys.auth, 'base64url');
  const server = createECDH('prime256v1');
  const pub = server.generateKeys();
  const salt = randomBytes(16);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), ua, pub]);
  const ikm = Buffer.from(hkdfSync('sha256', server.computeSecret(ua), auth, info, 32));
  const derive = (label: string, size: number) =>
    Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: ' + label + '\0', size));
  const cipher = createCipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
  if (Buffer.byteLength(data) > 2000) throw Error('too_large');
  return Buffer.concat([
    salt,
    Buffer.from([0, 0, 16, 0, 65]),
    pub,
    cipher.update(data + '\x02'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}
export async function sendPush(device: Device, message: string, keys: Vapid, transport: typeof fetch = fetch) {
  if (!knownProvider(device.endpoint) || !/^mailto:[^\s@]+@[^\s@]+$/.test(keys.contact))
    throw Error('invalid_push_configuration');
  const point = Buffer.from(keys.publicKey, 'base64url');
  const privateKey = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
      d: keys.privateKey,
    },
  });
  const claims = {
    aud: new URL(device.endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 3600,
    sub: keys.contact,
  };
  const input = b64({ typ: 'JWT', alg: 'ES256' }) + '.' + b64(claims);
  const signature = sign('sha256', Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString(
    'base64url',
  );
  const response = await transport(device.endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: 'vapid t=' + input + '.' + signature + ', k=' + keys.publicKey,
      TTL: '600',
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
    },
    body: new Uint8Array(encryptedPush(device, message)),
  });
  return response.status;
}
type Options = {
  db: SenderStore;
  secret: string;
  now: number;
  approved: boolean;
  budget: { reads: number; writes: number; largestBytes: number; accountBytes: number; checkedAt: number };
  evidence: (plan: AlertPlan) => Promise<Evidence>;
  deliver: (device: Device, data: string) => Promise<number>;
};
export async function dispatchDue({ db, secret, now, approved, budget: b, evidence, deliver }: Options) {
  const result = { accepted: 0, expired: 0, held: 0, failed: 0 };
  // Missing or stale official quota evidence is a hard stop for this optional job.
  if (
    !approved ||
    !b ||
    ![b.reads, b.writes, b.largestBytes, b.accountBytes, b.checkedAt].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    b.checkedAt > now ||
    now - b.checkedAt > 900000 ||
    b.reads >= 3499000 ||
    b.writes >= 69500 ||
    b.largestBytes >= 350000000 ||
    b.accountBytes >= 3500000000
  )
    return result;
  await db
    .prepare(
      'DELETE FROM shift_opt_in WHERE owner IN (SELECT owner FROM shift_opt_in WHERE expires<=? ORDER BY expires LIMIT 10)',
    )
    .bind(now)
    .run();
  const day = kstDayOf(new Date(now).toISOString());
  const { results } = await db
    .prepare(
      'SELECT owner,body FROM shift_opt_in WHERE due>? AND due<=? AND (sent_day IS NULL OR sent_day<>?) ORDER BY due LIMIT 100',
    )
    .bind(now - 15 * 60000, now, day)
    .all<{ owner: string; body: string }>();
  for (const { owner, body } of results ?? []) {
    try {
      const { device, plan } = await reveal(body, secret, owner);
      if (!validPlan(plan) || !knownProvider(device.endpoint)) {
        result.held++;
        continue;
      }
      const ev = await evidence(plan);
      const events = changes(plan, ev, now);
      if (!events.length) {
        result.held++;
        continue;
      }
      // Claim before the network operation. A cancellation/replacement invalidates
      // body. Never replay an ambiguous provider timeout.
      const claim = await db
        .prepare(
          'UPDATE shift_opt_in SET sent_day=?,shift_day=? WHERE owner=? AND body=? AND due=? AND (sent_day IS NULL OR sent_day<>?) AND (shift_day IS NULL OR shift_day<>?) RETURNING owner',
        )
        .bind(day, plan.day, owner, body, due(plan), day, plan.day)
        .first();
      if (!claim) {
        result.held++;
        continue;
      }
      const status = await deliver(
        device,
        JSON.stringify({
          day: plan.day,
          events,
          at: ev.current?.at,
          source: events.includes('holiday') ? ev.holiday?.source : undefined,
        }),
      );
      if (status === 404 || status === 410) {
        await db.prepare('DELETE FROM shift_opt_in WHERE owner=? AND body=?').bind(owner, body).run();
        result.expired++;
      } else if (status >= 200 && status < 300) result.accepted++;
      else result.failed++;
    } catch {
      result.failed++;
    }
  }
  return result;
}

// This exported entry point is deliberately not connected to a production timer.
// Its caller must supply evidence from the collection it has already performed.
type CollectedBatch = {
  current?: ShiftBriefingInput;
  previous?: ShiftBriefingInput;
  history?: ShiftBriefingInput[];
  holidays?: NonNullable<Evidence['holiday']>[];
};
export function sendCollectedBatch(
  options: Omit<Options, 'deliver' | 'evidence'>,
  batch: CollectedBatch,
  keys: Vapid,
  transport: typeof fetch = fetch,
) {
  const evidence = async (plan: AlertPlan): Promise<Evidence> => ({
    current: batch.current && collected(plan, batch.current),
    previous: batch.previous && collected(plan, batch.previous),
    history: batch.history?.flatMap((day) => collected(plan, day) ?? []),
    holiday: batch.holidays?.find((h) => h.country === plan.country && h.first === plan.day && h.verified),
  });
  return dispatchDue({ ...options, evidence, deliver: (device, data) => sendPush(device, data, keys, transport) });
}
