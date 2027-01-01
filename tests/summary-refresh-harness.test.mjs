import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as initialSummary from '../lib/summary-start.ts';
import * as policy from '../lib/summary-refresh-policy.ts';
import {shortensSummaryRecheck} from '../lib/summary-recheck.ts';
import {kstDayOf} from '../lib/kst.ts';

// Execute the production loader, not a test copy. Only I/O and the wall clock
// are replaced, while validation, backoff and freshness use their real modules.
const source = readFileSync(new URL('../app/live-summary.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(`${source}\nexport {loadSummary, summaryCache, summaryPending, watchSummary, MAX_IDLE_SUMMARIES};`, {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX},
}).outputText;
const START = Date.parse('2026-11-04T11:01:00+09:00');
const good = (now = START) => ({mode: 'live-summary', generatedAt: new Date(now).toISOString(),
  todayKst: '2026-11-04', serviceDateKst: '2026-11-04', dayRelation: 'TODAY', areas: {}, sources: [],
  airport: {todayExpectedPassengersTotal: 42, forecastCoverage: {all: 'COMPLETE'},
    arrivalForecast: {forecastCoverage: {all: 'COMPLETE'}}, congestion: [{terminal: 'T2', zone: 'DG1_A',
      observedAt: new Date(now - 4 * 60_000).toISOString(), retrievedAt: new Date(now - 3 * 60_000).toISOString(),
      freshness: 'LIVE', collectionStatus: 'LIVE', waitTimeMinutes: 0, waitTimeRaw: '0'}]}});

function harness(read) {
  let now = START;
  const calls = [];
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
  const exports = {};
  const timers = new Set();
  const document = Object.assign(new EventTarget(), {visibilityState:'visible'});
  const window = new EventTarget();
  const navigator = {onLine: true};
  vm.runInNewContext(compiled, {exports, Date: Clock, URLSearchParams, document, window, navigator,
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    require(name) {
      // This VM tests the base cache without mounting any React subscribers.
      if (name === './fast-waits') return {useFastWaits: value => value};
      if (name.endsWith('/demand-presentation')) return {kstDay: kstDayOf};
      if (name.endsWith('/summary-recheck')) return {shortensSummaryRecheck};
      if (name.endsWith('/summary-start')) return initialSummary;
      if (name.endsWith('/summary-refresh-policy')) return policy;
      if (name.endsWith('/read-stored-json')) return {readStoredJson(url, init) {calls.push({url, init}); return read(url, init);}};
      if (name === 'react' || name === 'react/jsx-runtime') return {};
      throw new Error(`Unexpected module: ${name}`);
    },
  });
  return {...exports, calls, timers, window, navigator, document, advance(ms) {now += ms;}, now: () => now,
    load: (date = null, key = 'today') => exports.loadSummary(date, undefined, key),
    due(key = 'today') {now = exports.summaryCache.get(key).recheckAt;},
  };
}

test('malformed HTTP success releases the pending slot and later recovers', async () => {
  let malformed = true;
  const h = harness(() => malformed ? {...good(), sources: {}} : good(h.now()));
  assert.equal(await h.load(), null);
  assert.equal(h.summaryPending.size, 0);
  assert.equal(h.summaryCache.get('today').failures, 1);
  assert.equal(h.summaryCache.get('today').recheckAt - h.now(), 60_000);
  malformed = false; h.due();
  assert.equal((await h.load()).airport.todayExpectedPassengersTotal, 42);
  assert.equal(h.calls.length, 2);
  assert.equal(h.summaryPending.size, 0);
  assert.equal(h.summaryCache.get('today').failures, 0);
});

test('malformed refresh preserves exact last-good provider values and clocks', async () => {
  let broken = false;
  const h = harness(() => broken ? {...good(), airport: []} : good());
  const initial = await h.load();
  broken = true; h.due();
  const retained = await h.load();
  assert.equal(retained.airport, initial.airport);
  assert.equal(retained.generatedAt, initial.generatedAt);
  assert.equal(retained.airport.congestion[0].waitTimeMinutes, 0);
  assert.equal(retained.airport.congestion[0].observedAt, initial.airport.congestion[0].observedAt);
  assert.equal(retained.clientRefresh.failedAt, new Date(h.now()).toISOString());
  assert.equal(initial.clientRefresh, undefined);
  assert.equal(h.summaryPending.size, 0);
});

test('synchronous read throws and asynchronous body failures cannot stop retries', async () => {
  let attempt = 0;
  const h = harness(() => {
    if (++attempt === 1) throw new TypeError('sync loader error');
    if (attempt === 2) return Promise.reject(new SyntaxError('invalid JSON body'));
    return good(h.now());
  });
  assert.equal(await h.load(), null);
  assert.equal(h.summaryPending.size, 0);
  h.due(); assert.equal(await h.load(), null);
  assert.equal(h.summaryPending.size, 0);
  h.due(); assert.equal((await h.load()).mode, 'live-summary');
  assert.equal(attempt, 3);
});

test('concurrent subscribers share one request and healthy cache prevents extra reads', async () => {
  let release;
  const wait = new Promise(resolve => {release = resolve;});
  const h = harness(() => wait);
  const a = h.load(), b = h.load(), c = h.load();
  await Promise.resolve();
  assert.equal(h.calls.length, 1);
  assert.equal(h.summaryPending.size, 1);
  release(good());
  const results = await Promise.all([a, b, c]);
  assert.equal(results[0], results[1]);
  assert.equal(results[0], results[2]);
  assert.equal(h.summaryPending.size, 0);
  await h.load();
  assert.equal(h.calls.length, 1);
});

test('failure cadence backs off, stays capped, and resets after success', async () => {
  let fail = true;
  const h = harness(() => fail ? Promise.reject(new Error('offline')) : good(h.now()));
  for (const delay of [60_000, 120_000, 240_000, 300_000, 300_000]) {
    assert.equal(await h.load(), null);
    assert.equal(h.summaryCache.get('today').recheckAt - h.now(), delay);
    h.due();
  }
  assert.equal(h.summaryCache.get('today').failures, 4);
  fail = false;
  assert.equal((await h.load()).clientRefresh, undefined);
  assert.equal(h.summaryCache.get('today').failures, 0);
  fail = true; h.due(); await h.load();
  assert.equal(h.summaryCache.get('today').recheckAt - h.now(), 60_000);
});

test('initial read consumes preload, subsequent reads avoid browser cache without busting URLs', async () => {
  const h = harness(() => good(h.now()));
  await h.load(); h.due(); await h.load();
  assert.equal(h.calls[0].init.cache, 'default');
  assert.equal(h.calls[1].init.cache, 'no-cache');
  assert.equal(h.calls[0].url, '/api/live/summary');
  assert.equal(h.calls[1].url, h.calls[0].url);
});

test('wrong-date success is rejected and midnight bounds the existing key retry', async () => {
  const h = harness(() => good(h.now()));
  assert.equal(await h.load('2026-11-05', 'tomorrow'), null);
  assert.equal(h.summaryPending.size, 0);
  h.advance(Date.parse('2026-11-04T23:59:30+09:00') - h.now());
  await h.load(null, 'night');
  assert.equal(h.summaryCache.get('night').recheckAt, Date.parse('2026-11-05T00:00:00+09:00'));
});

test('a future generated clock cannot pin the cache against correctly timed recovery', async () => {
  let future = true;
  const h = harness(() => ({...good(h.now()), generatedAt: new Date(h.now() + (future ? 86_400_000 : 0)).toISOString()}));
  const initial = await h.load();
  assert.equal(Date.parse(initial.generatedAt) > h.now(), true);
  assert.equal(h.summaryCache.get('today').recheckAt - h.now(), 60_000);
  future = false; h.due();
  const recovered = await h.load();
  assert.equal(recovered.generatedAt, new Date(h.now()).toISOString());
  assert.equal(recovered.clientRefresh, undefined);
  assert.equal(h.summaryCache.get('today').failures, 0);
  assert.equal(h.calls.length, 2);
});

test('an older nonfuture snapshot preserves last-good clocks until a newer response arrives', async () => {
  let state = 'initial';
  const h = harness(() => good(state === 'older' ? START - 60_000 : h.now()));
  const initial = await h.load();
  state = 'older'; h.due();
  const retained = await h.load();
  assert.equal(retained.generatedAt, initial.generatedAt);
  assert.equal(retained.airport, initial.airport);
  assert.equal(retained.airport.congestion[0].observedAt, initial.airport.congestion[0].observedAt);
  assert.equal(retained.clientRefresh.failedAt, new Date(h.now()).toISOString());
  assert.equal(h.summaryCache.get('today').failures, 1);
  assert.equal(h.summaryPending.size, 0);
  state = 'newer'; h.due();
  const recovered = await h.load();
  assert.equal(recovered.generatedAt, new Date(h.now()).toISOString());
  assert.equal(recovered.clientRefresh, undefined);
  assert.equal(h.summaryCache.get('today').failures, 0);
  assert.equal(h.calls.length, 3);
});


test('one clock per key, cleanup after the last card, and bounded idle snapshots', async () => {
  const h = harness(() => good(h.now()));
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const first = [], second = [];
  const key = '2026-11-04|';
  const offFirst = h.watchSummary('2026-11-04', undefined, key, entry => first.push(entry.value));
  const offSecond = h.watchSummary('2026-11-04', undefined, key, entry => second.push(entry.value));
  await flush();
  assert.equal(h.timers.size, 1);
  assert.equal(h.calls.length, 1);
  assert.equal(first.at(-1), second.at(-1));
  offFirst();
  h.due(key);
  h.window.dispatchEvent(new Event('pageshow'));
  await flush();
  assert.equal(h.timers.size, 1);
  assert.equal(h.calls.length, 2);
  assert.notEqual(first.at(-1), second.at(-1));
  for (let i = 0; i < 20; i++) await h.load(null, 'month-' + i);
  assert.equal(h.summaryCache.size, h.MAX_IDLE_SUMMARIES + 1);
  assert.equal(h.summaryCache.get(key).value, second.at(-1));
  assert.ok(!h.summaryCache.has('month-0'));
  assert.ok(h.summaryCache.has('month-19'));
  offSecond();
  assert.equal(h.timers.size, 0);
  assert.equal(h.summaryCache.size, h.MAX_IDLE_SUMMARIES);
  h.window.dispatchEvent(new Event('online'));
  await flush();
  assert.equal(h.timers.size, 0);
});

test('reconnecting rechecks only offline failures immediately and shares the read across cards', async () => {
  const flush = () => new Promise(resolve => setImmediate(resolve));
  let response = 'offline';
  const h = harness(() => {
    if (response === 'offline') throw new TypeError('offline');
    if (response === 'invalid') return {...good(), sources: {}};
    return good(h.now());
  });
  const key = '2026-11-04|';
  const first = [], second = [];
  h.navigator.onLine = false;
  const a = h.watchSummary('2026-11-04', undefined, key, entry => first.push(entry.value));
  const b = h.watchSummary('2026-11-04', undefined, key, entry => second.push(entry.value));
  await flush();
  assert.equal(h.calls.length, 1);
  assert.equal(first.at(-1), null);
  h.advance(1_000);
  h.window.dispatchEvent(new Event('pageshow'));
  await flush();
  assert.equal(h.calls.length, 1);
  h.navigator.onLine = true;
  response = 'valid';
  for (let i = 0; i < 5; ++i) h.window.dispatchEvent(new Event('online'));
  await flush();
  assert.equal(h.calls.length, 2);
  assert.equal(first.at(-1).airport.todayExpectedPassengersTotal, 42);
  assert.equal(first.at(-1), second.at(-1));
  const previous = first.at(-1);
  response = 'offline';
  h.navigator.onLine = false;
  h.due(key);
  h.window.dispatchEvent(new Event('pageshow'));
  await flush();
  assert.equal(h.calls.length, 3);
  assert.equal(first.at(-1).airport, previous.airport);
  h.navigator.onLine = true;
  h.document.visibilityState = 'hidden';
  h.window.dispatchEvent(new Event('online'));
  await flush();
  assert.equal(h.calls.length, 3);
  response = 'invalid';
  h.document.visibilityState = 'visible';
  h.document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.equal(h.calls.length, 4);
  assert.equal(first.at(-1).airport, previous.airport);
  h.window.dispatchEvent(new Event('online'));
  await flush();
  assert.equal(h.calls.length, 4, 'real HTTP or payload failures still respect backoff');
  a(); b();
});

test('degraded empty HTTP 200 cannot erase the same-day airport snapshot and a real zero recovers',async()=>{
 let empty=false;
 const h=harness(()=>empty?{...good(h.now()),readStatus:{status:'DEGRADED'},airport:{}}:{...good(h.now()),airport:{todayExpectedPassengersTotal:0}});
 const initial=await h.load();
 empty=true; h.due();
 const retained=await h.load();
 assert.equal(retained.generatedAt,initial.generatedAt);
 assert.equal(retained.airport.todayExpectedPassengersTotal,0);
 assert.ok(retained.clientRefresh.failedAt);
 empty=false; h.due();
 assert.equal((await h.load()).clientRefresh,undefined);
});

test('a verified empty result still clears prior data even after a degraded response',()=>{
 const prior=good();
 const empty={...good(),airport:{}};
 assert.equal(policy.isValidSummaryRefreshPayload({...empty,readStatus:{status:'COMPLETE'}},null,prior),true);
 assert.equal(policy.isValidSummaryRefreshPayload({...empty,readStatus:{status:'DEGRADED'}},null,prior),false);
 assert.equal(policy.isValidSummaryRefreshPayload({...empty,readStatus:{status:'DEGRADED'}},null,{...prior,serviceDateKst:'2026-11-03'}),true);
});
