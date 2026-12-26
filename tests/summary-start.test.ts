import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { summaryStartScript, takeStartedSummary } from '../lib/summary-start';

function start(body: () => Promise<unknown>, status = 200, timer?: { now: () => number }) {
  const calls: string[] = [];
  const browser: Window = {performance:timer} as Window;
  const controller: AbortController[] = [];
  const deadlines: (() => void)[] = [];
  const clock = new Date('2026-12-26T23:59:55+09:00').getTime();
  const context = vm.createContext({
    window: browser, Date: { now: () => clock }, AbortController: class extends AbortController {
      constructor() {super(); controller.push(this);}
    },
    setTimeout(fn:()=>void, ms:number) {assert.equal(ms, 15000); deadlines.push(fn);},
    async fetch(url:string) {calls.push(url);return {ok:status===200,json:body};},
  });
  vm.runInContext(summaryStartScript, context);
  vm.runInContext(summaryStartScript, context);
  return {browser, clock, calls, deadlines, controller};
}

test('the first anonymous summary is issued once, consumed once and never mistaken for a dated or monthly read', async()=>{
  const value={mode:'live-summary'};
  const {browser,clock,calls}=start(async()=>value);
  assert.deepEqual(calls,['/api/live/summary']);
  for (const query of ['?date=2026-12-26','?month=2026-12','?_day=2026-12-26']) {
    assert.equal(takeStartedSummary('/api/live/summary'+query,browser,clock),undefined);
  }
  assert.equal(await takeStartedSummary('/api/live/summary',browser,clock+1000),value);
  assert.equal(takeStartedSummary('/api/live/summary',browser,clock+1001),undefined);
});
test('expired or pre-midnight starts are never used on a fresh day',()=>{
  for(const elapsed of [-1,5000,16000]) {
    const {browser,clock}=start(async()=>({}));
    assert.equal(takeStartedSummary('/api/live/summary',browser,clock+elapsed),undefined);
  }
});
test('HTTP errors, interrupted bodies and deadline expiry cannot yield successful data',async()=>{
  const body=async()=>({unexpected:true});
  for(const {browser,clock} of [start(body,503), start(async()=>{throw Error('interrupted')})]){
    assert.equal(await takeStartedSummary('/api/live/summary',browser,clock),null);
  }
  const {browser,clock,deadlines,controller}=start(body);
  const read=takeStartedSummary('/api/live/summary',browser,clock);
  deadlines[0]();
  assert.equal(controller[0].signal.aborted,true);
  assert.equal(await read,null);
});

test('elapsed time survives a small device clock correction but not a stale or cross-day request',async()=>{
  for (const [wall,elapsed,expected] of [[-450,400,true],[-450,15000,false],[-450,-1,false],[5000,400,false],[15000,400,false],[-20000,400,false]] as const) {
    let tick=800;
    const {browser,clock}=start(async()=>42,200,{now:()=>tick});
    tick+=elapsed;
    assert.equal(await takeStartedSummary('/api/live/summary',browser,clock+wall),expected?42:undefined);
  }
});
