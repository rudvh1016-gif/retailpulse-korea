import type {Feature, FeatureMetric} from './feature-catalog';
import {onShiftVisibility,shiftUncovered,shiftCover} from './shift-visibility';

type Send = (feature:Feature,metric:FeatureMetric,seconds?:number)=>void;

// A feature is the selected panel, not every component mounted behind it.
// Use monotonic time. Flush increments only, including before a page is frozen.
export function watchFeature(feature:Feature, send:Send, now=()=>performance.now()) {
  const minute = 60_000;
  let start:number|null=null, lastInput=0, total=0;
  let opened=false, reached=false, stopped=false;
  let timer:ReturnType<typeof setTimeout>|undefined;

  function flush() {
    clearTimeout(timer);
    if (start===null) return;
    const elapsed = Math.max(0, Math.round(Math.min(now(),lastInput+minute,start+minute)-start));
    start=null;
    total+=elapsed;
    if (total>=10000 && !reached) {
      reached=true;
      send(feature,'ten');
    }
    if (elapsed) send(feature,'time',elapsed/1000);
  }
  // A modal can unmount without toggle or focus restoration. Watch only
  // its ancestry while blocked, including removal of a containing portal.
  let blocker:MutationObserver|undefined;
  function watchCover() {
    blocker?.disconnect();
    if (stopped || typeof MutationObserver==='undefined') return;
    const cover=shiftCover();
    if (!cover) return;
    blocker=new MutationObserver(()=>{
      if (stopped) return;
      if (cover.isConnected && shiftCover()===cover) return;
      sync();
    });
    blocker.observe(cover,{attributes:true,attributeFilter:['open','hidden','role','aria-modal']});
    for(let node=cover.parentNode;node;node=node.parentNode) blocker.observe(node,{childList:true});
  }
  function resume() {
    if (stopped || start!==null || !document.hasFocus()) return;
    if (!shiftUncovered()) { watchCover(); return; }
    blocker?.disconnect();
    start=lastInput=now();
    if (!opened) {
      opened=true;
      send(feature,'open');
    }
    timer=setTimeout(checkpoint,minute);
  }
  function checkpoint() {
    if (stopped || start===null) return;
    const active=now()-lastInput<minute;
    const previous=lastInput;
    flush();
    if (active) {
      resume();
      lastInput=previous;
    }
  }
  function activity() {
    if (start!==null && (now()-lastInput>=minute || now()-start>=minute)) flush();
    if (start===null) resume();
    else lastInput=now();
  }
  function sync() {
    if (document.hasFocus() && shiftUncovered()) resume();
    else { flush(); watchCover(); }
  }

  const unsubscribe=onShiftVisibility(sync);
  // An open calendar may be removed before its closing toggle bubbles.
  // Focus restoration also handles dialogs mounted after the initial scan.
  document.addEventListener('focusin',sync,true);
  const inputs=['pointerdown','keydown','scroll','touchstart'];
  for (const name of inputs) document.addEventListener(name,activity,{passive:true,capture:true});
  window.addEventListener('blur',flush);
  window.addEventListener('pagehide',flush);
  window.addEventListener('focus',resume);
  window.addEventListener('pageshow',resume);
  resume();
  return ()=>{
    stopped=true;
    blocker?.disconnect();
    unsubscribe();
    document.removeEventListener('focusin',sync,true);
    for (const name of inputs) document.removeEventListener(name,activity,true);
    window.removeEventListener('blur',flush);
    window.removeEventListener('pagehide',flush);
    window.removeEventListener('focus',resume);
    window.removeEventListener('pageshow',resume);
    flush();
  };
}
