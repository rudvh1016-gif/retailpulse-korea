// WebKit downloads <link rel="preload" as="fetch"> and the first JS fetch
// separately. Start one ordinary same-origin read before hydration instead.
// This constant is emitted only on routes with a live summary, never in the
// offline bundle or on the privacy / support documents. No user input here.
export const summaryStartScript = `(()=>{
  if(window.__koretailFirstSummary || typeof AbortController==='undefined' || typeof fetch!=='function')return;
  const controller=new AbortController();
  const started={at:Date.now(), tick:window.performance?.now?.(), result:fetch('/api/live/summary',{
    headers:{accept:'application/json'},signal:controller.signal
  }).then(response=>response.ok?response.json():null)
    .then(value=>controller.signal.aborted?null:value).catch(()=>null)};
  window.__koretailFirstSummary=started;
  setTimeout(()=>{
    controller.abort();
    if(window.__koretailFirstSummary===started)delete window.__koretailFirstSummary;
  },15000);
})();`;

type StartupWindow = Window & {
  __koretailFirstSummary?: {at:number; tick?:number; result:Promise<unknown>};
};

export function takeStartedSummary(url:string, target:StartupWindow, now:number) {
  if (url !== '/api/live/summary') return;
  const started = target.__koretailFirstSummary;
  if (!started) return;
  delete target.__koretailFirstSummary;
  const day = (ms:number) => Math.floor((ms + 9 * 3600000) / 86400000);
  // Synchronizing the device clock can move Date.now() slightly backwards
  // during hydration. Use elapsed time for expiry and the wall clock for KST.
  const wall = now - started.at;
  const tick = target.performance?.now?.();
  const elapsed = tick == null || started.tick == null ? wall : tick - started.tick;
  if (elapsed >= 0 && elapsed < 15000 && Math.abs(wall) < 15000 && day(now) === day(started.at)) {
    return started.result;
  }
}
