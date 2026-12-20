import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

test('presentation clock aligns all panels to KST midnight and resumes once after sleep', () => {
  const source = readFileSync(new URL('../app/presentation-clock.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS},
  }).outputText;
  const timers = new Map();
  const document = Object.assign(new EventTarget(), {visibilityState:'visible'});
  const window = Object.assign(new EventTarget(), {
    setTimeout(fn, delay) {timers.set(fn, delay); return fn;},
    clearTimeout(fn) {timers.delete(fn);},
  });
  let now = Date.parse('2026-12-19T23:59:57.200+09:00');
  const exports = {}, hooks = [];
  class Clock extends Date {static now() {return now;}}
  vm.runInNewContext(compiled, {exports, Date: Clock, document, window, require(name) {
    assert.equal(name, 'react');
    return {useSyncExternalStore(subscribe, snapshot, initial) {
      hooks.push({subscribe, snapshot});
      return initial();
    }};
  }});
  const reference = '2026-12-19T09:22:00+09:00';
  for (let panel = 0; panel < 2; panel++)
    assert.equal(exports.usePresentationClock(reference), Date.parse(reference));
  const values = [[], []];
  const stop = hooks.map(({subscribe,snapshot},i) => subscribe(() => values[i].push(snapshot())));
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0], 2800);
  now += 2800;
  [...timers.keys()][0]();
  for (const updates of values) assert.equal(updates.at(-1), now);
  assert.equal([...timers.values()][0], 60_000);
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size, 0);
  now += 130_000;
  document.visibilityState = 'visible';
  window.dispatchEvent(new Event('focus'));
  for (const updates of values) assert.equal(updates.at(-1), now);
  assert.equal([...timers.values()][0], 50_000);
  stop[0]();
  assert.equal(timers.size, 1);
  stop[1]();
  window.dispatchEvent(new Event('pageshow'));
  assert.equal(timers.size, 0);
});
