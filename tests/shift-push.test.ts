import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createECDH, randomBytes, createDecipheriv, hkdfSync, createPublicKey, verify } from 'node:crypto';
import { due, changes, validPlan, scopeOf, type AlertPlan } from '../lib/shift-alerts';
import { shiftKstDay } from '../lib/kst';
import { subscriptions, knownProvider, type PushEnv } from '../lib/shift-subscriptions';
import { runInNewContext } from 'node:vm';
import { sendPush, dispatchDue, sendCollectedBatch } from '../scripts/shift-push';
const plan: AlertPlan = {
  day: '2026-12-16',
  when: 'morning',
  early: true,
  terminal: 'T2',
  zone: 'EAST+',
  start: 390,
  end: 930,
  country: 'JP',
  peak: true,
  destination: true,
  holiday: true,
  task: false,
};
const now = due(plan),
  snapshot = { day: plan.day, at: now - 60000, total: 50, country: 21, peak: 540, scope: scopeOf(plan) };
const previous = { ...snapshot, at: now - 16 * 60000, country: 15, peak: 480 };
const history = [1, 2, 3].map((i) => ({
  ...previous,
  day: shiftKstDay(plan.day, -7 * i),
  at: now - i * 7 * 86400000,
}));
const holiday = {
  country: 'JP',
  first: plan.day,
  last: '2026-12-17',
  verified: true,
  source: 'https://example.org/calendar',
};
const secret = () => randomBytes(32).toString('base64url');
const ua = createECDH('prime256v1');
const device = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/fixture-only',
  keys: { p256dh: ua.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
};
const vapid = createECDH('prime256v1');
const keys = {
  publicKey: vapid.generateKeys().toString('base64url'),
  privateKey: vapid.getPrivateKey().toString('base64url'),
  contact: 'mailto:fixture@example.org',
};
test('same-scope verified changes, sample limits, ties, early mornings, zero base and KST delay', () => {
  assert.equal(validPlan({ ...plan, early: false }), false);
  assert.equal(new Date(now).toISOString(), '2026-12-15T20:30:00.000Z');
  assert.deepEqual(changes({ ...plan, task: true }, { current: snapshot, previous, history, holiday }, now), [
    'task',
    'peak',
    'increase',
    'mix',
    'holiday',
  ]);
  assert.deepEqual(
    changes(plan, { current: { ...snapshot, country: null, peak: null }, previous, history }, now),
    [],
  );
  assert.deepEqual(
    changes(
      plan,
      { current: snapshot, previous: { ...previous, at: snapshot.at }, history: history.slice(1) },
      now,
    ),
    [],
  );
  assert.deepEqual(
    changes(
      plan,
      {
        current: snapshot,
        previous: { ...previous, scope: 'T2/EAST' },
        history: history.map((r) => ({ ...r, country: 0 })),
      },
      now,
    ),
    [],
  );
  assert.deepEqual(
    changes(plan, { current: { ...snapshot, total: 19, country: 9, peak: null }, previous }, now),
    [],
  );
  assert.deepEqual(changes(plan, { current: snapshot, previous, history, holiday }, now + 900000), []);
  assert.deepEqual(changes(plan, { current: { ...snapshot, at: now - 3600000 }, previous, history }, now), []);
  assert.deepEqual(changes(plan, { current: { ...snapshot, country: 20, peak: null }, previous }, now), ['mix']);
});
test('encrypted transport is independently decryptable and VAPID verifies with the public key', async () => {
  const code = await sendPush(device, 'fixture', keys, async (url, init) => {
    assert.equal(url, device.endpoint);
    assert.equal(init?.redirect, 'error');
    const auth = new Headers(init?.headers).get('Authorization')!.split('t=')[1].split(',')[0];
    const [header, claims, sig] = auth.split('.');
    assert.equal(JSON.parse(Buffer.from(claims, 'base64url').toString()).aud, 'https://fcm.googleapis.com');
    const pt = vapid.getPublicKey();
    const pub = createPublicKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: pt.subarray(1, 33).toString('base64url'),
        y: pt.subarray(33).toString('base64url'),
      },
    });
    assert.ok(
      verify(
        'sha256',
        Buffer.from(header + '.' + claims),
        { key: pub, dsaEncoding: 'ieee-p1363' },
        Buffer.from(sig, 'base64url'),
      ),
    );
    const body = Buffer.from(init!.body as Uint8Array),
      ephemeral = body.subarray(21, 86);
    const secret = ua.computeSecret(ephemeral),
      info = Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), ephemeral]);
    const ikm = Buffer.from(hkdfSync('sha256', secret, Buffer.from(device.keys.auth, 'base64url'), info, 32));
    const derive = (name: string, length: number) =>
      Buffer.from(hkdfSync('sha256', ikm, body.subarray(0, 16), 'Content-Encoding: ' + name + '\0', length));
    const decipher = createDecipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
    decipher.setAuthTag(body.subarray(-16));
    assert.equal(
      Buffer.concat([decipher.update(body.subarray(86, -16)), decipher.final()]).toString(),
      'fixture\x02',
    );
    return new Response(null, { status: 201 });
  });
  assert.equal(code, 201);
});
function context() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('docs/shift-push-review.sql', 'utf8'));
  const db = {
    prepare(text: string) {
      const stmt = sql.prepare(text);
      return {
        bind(...args: SQLInputValue[]) {
          return {
            first: async () => stmt.get(...args),
            run: async () => stmt.run(...args),
            all: async () => ({ results: stmt.all(...args) }),
          };
        },
      };
    },
  } as unknown as D1Database;
  const env: PushEnv = {
    SHIFT_PUSH_KEY: secret(),
    SHIFT_PUSH_PUBLIC: keys.publicKey,
    SHIFT_PUSH_ENABLED: 'approved',
    SHIFT_PUSH_DB: db,
    SHIFT_PUSH_LIMIT: { limit: async () => ({ success: true }) },
  };
  const owner = secret();
  const call = (payload: object = { device, plan, owner }, method = 'POST', params: PushEnv = env) =>
    subscriptions(
      new Request('https://koretaildata.com/api/shift-push', {
        method,
        headers: {
          Origin: 'https://koretaildata.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '192.0.2.1',
        },
        body: JSON.stringify(payload),
      }),
      params,
      now - 3600000,
    );
  const opts = {
    db,
    now,
    approved: true,
    budget: { reads: 1, writes: 1, largestBytes: 1, accountBytes: 1, checkedAt: now },
    secret: env.SHIFT_PUSH_KEY!,
    evidence: async () => ({ current: snapshot, previous }),
    deliver: async () => 201,
  };
  return { sql, call, opts, owner, env };
}
test('registration off by default, bounded and encrypted. Concurrent runs claim only once, unsubscribe requires ownership', async () => {
  const { sql, call, opts, owner, env } = context();
  assert.equal((await call(undefined, 'POST', {})).status, 503);
  assert.equal((await call({ owner, device, plan: { ...plan, name: 'private' } })).status, 400);
  assert.equal((await call({ owner, device, plan, huge: 'x'.repeat(5000) })).status, 400);
  assert.equal(
    (await call(undefined, 'POST', { ...env, SHIFT_PUSH_LIMIT: { limit: async () => ({ success: false }) } }))
      .status,
    429,
  );
  for (const bad of [
    'http://fcm.googleapis.com/path',
    'https://fcm.googleapis.com.evil.example/path',
    'https://localhost/path',
    'https://web.push.apple.com:8080/abcdefghi',
  ])
    assert.equal(knownProvider(bad), false);
  assert.equal((await call()).status, 200);
  assert.equal((await call()).status, 200);
  assert.notEqual((await call({ owner: secret(), device, plan })).status, 200);
  const records = () => sql.prepare('select * from shift_opt_in').all();
  assert.equal(records().length, 1);
  assert.ok(!JSON.stringify(records()).includes(device.endpoint));
  await call({ owner: secret() }, 'DELETE');
  assert.equal(records().length, 1);
  assert.equal((await dispatchDue({ ...opts, approved: false })).accepted, 0);
  assert.equal((await dispatchDue({ ...opts, budget: { ...opts.budget, writes: 99999 } })).accepted, 0);
  assert.equal((await dispatchDue({ ...opts, evidence: async () => ({}) })).accepted, 0);
  const results = await Promise.all([dispatchDue(opts), dispatchDue(opts)]);
  assert.equal(
    results.reduce((n, r) => n + r.accepted, 0),
    1,
  );
  await call({ owner }, 'DELETE');
  assert.equal(records().length, 0);
  assert.equal((await call(undefined, 'PATCH')).status, 409);
  assert.equal(records().length, 0);
  assert.equal((await dispatchDue(opts)).accepted, 0);
  sql.close();
});
test('expired endpoints removed, ambiguous provider errors never replayed, cancellation before claim prevents dispatch', async () => {
  for (const code of [404, 410, 503]) {
    const { call, opts, sql } = context();
    await call();
    const result = await dispatchDue({ ...opts, deliver: async () => code });
    assert.equal(result.expired, code === 503 ? 0 : 1);
    assert.equal((await dispatchDue(opts)).accepted, 0);
    sql.close();
  }
  const { call, opts, sql, owner } = context();
  await call();
  const r = await dispatchDue({
    ...opts,
    evidence: async () => {
      await call({ owner }, 'DELETE');
      return { previous, current: snapshot };
    },
  });
  assert.equal(r.accepted, 0);
  sql.close();
});

test('collected batch delivers a single encrypted reminder to a stub without flight data, gated by verified budget', async () => {
  const { call, opts, sql, owner } = context();
  assert.equal((await call({ owner, device, plan: { ...plan, task: true } })).status, 200);
  let seen = 0;
  const send: typeof fetch = async (endpoint, request) => {
    seen++;
    assert.equal(endpoint, device.endpoint);
    assert.equal(new Headers(request!.headers).get('content-encoding'), 'aes128gcm');
    assert.equal(Buffer.from(request!.body as Uint8Array).includes('task'), false);
    return new Response(null, { status: 201 });
  };
  for (const budget of [
    { ...opts.budget, largestBytes: 350000000 },
    { ...opts.budget, checkedAt: now - 900001 },
  ]) {
    assert.equal((await sendCollectedBatch({ ...opts, budget }, {}, keys, send)).accepted, 0);
  }
  assert.equal(seen, 0);
  assert.equal((await sendCollectedBatch(opts, {}, keys, send)).accepted, 1);
  assert.equal((await sendCollectedBatch(opts, {}, keys, send)).accepted, 0);
  assert.equal(seen, 1);
  sql.close();
});
test('closed app push opens a fixed same-origin briefing without exposing settings or accepting a supplied URL', async () => {
  const handlers: Record<string, (e: object) => void> = {};
  const urls: string[] = [],
    posted: object[] = [];
  const message = {
    day: plan.day,
    events: ['peak'],
    at: now,
    source: 'https://example.org/calendar',
    url: 'https://example.org/foreign',
  };
  let shown: { body: string; data: object } | undefined;
  const self = {
    location: { origin: 'https://koretaildata.com' },
    addEventListener: (type: string, fn: (e: object) => void) => {
      handlers[type] = fn;
    },
    registration: {
      showNotification: async (_title: string, options: typeof shown) => {
        shown = options;
      },
    },
    clients: {
      matchAll: async () => [],
      openWindow: async (url: string) => {
        urls.push(url);
        return { postMessage: (v: object) => posted.push(v) };
      },
    },
  };
  runInNewContext(readFileSync('public/shift-push.js', 'utf8'), { self, URL });
  assert.equal(handlers.fetch, undefined);
  let outcome: Promise<void> | undefined;
  const waitUntil = (p: Promise<void>) => {
    outcome = p;
  };
  handlers.push({ data: { json: () => message }, waitUntil });
  await outcome;
  assert.equal(shown?.body, '다음 근무에 확인할 변화가 있어요');
  const click = (data: object) => handlers.notificationclick({ notification: { close() {}, data }, waitUntil });
  click({ ...message, day: '../path' });
  assert.equal(urls.length, 0);
  click(shown!.data);
  await outcome;
  assert.deepEqual(urls, ['https://koretaildata.com/ko?insight=briefing&via=push&date=' + plan.day]);
  const request = (url: string) =>
    handlers.message({
      source: { url, postMessage: (v: object) => posted.push(v) },
      data: { type: 'shift-reason', day: plan.day },
    });
  request(message.url);
  assert.equal(posted.length, 1);
  request(urls[0]);
  assert.equal(posted.length, 2);
});
