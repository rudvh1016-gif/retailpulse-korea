import type {FeatureAction} from './feature-catalog';
import {onShiftVisibility} from './shift-visibility';

type Exposure = Extract<FeatureAction, `t2_${string}`>;
export type SummaryState = 't2_ready' | 't2_partial' | 't2_error' | 't2_missing';
export function comparisonState(complete:boolean, pending:boolean, partial:boolean, failed:boolean): SummaryState | null {
  if (pending) return null;
  if (complete) return 't2_ready';
  if (partial) return 't2_partial';
  return failed ? 't2_error' : 't2_missing';
}

// The report itself is a modal. Only count content inside the foreground dialog.
// Selectors are fixed. Nothing from the DOM is passed to analytics.
export function observeIntegration(
  dialog: HTMLDialogElement, state: SummaryState | 't2_option_seen', airlines: boolean,
  seen: Set<FeatureAction>, send: (action:FeatureAction)=>void,
) {
  if (typeof IntersectionObserver === 'undefined') return () => {};
  const targets = new Map<Element,Exposure>();
  const add = (selector:string, event:Exposure) => {
    const el = dialog.querySelector(selector);
    if (el && !seen.has(event)) targets.set(el,event);
  };
  if (state==='t2_option_seen') add('.kr-option.kr-integration',state);
  else if (state==='t2_ready') {
    add('.kr-hero.kr-integration .kr-flight-value',state);
    add('.kr-month-routes tbody tr:first-child','t2_routes_seen');
    if (airlines) add('.kr-cohort p:first-of-type','t2_airlines_seen');
  } else if (state==='t2_partial') add('.kr-partial .kr-metric, .kr-partial .kr-missing',state);
  else add('.kr-card[role="status"]',state);
  if (!targets.size) return () => {};

  let observer:IntersectionObserver|undefined;
  let stopped=false;
  function active() {
    const intro=document.documentElement.dataset.koretailIntro;
    return !stopped && dialog.open && dialog.isConnected && document.hasFocus() &&
      document.visibilityState==='visible' && intro!=='pending' && intro!=='open';
  }
  function refresh() {
    observer?.disconnect();
    observer=undefined;
    if (!active() || !targets.size) return;
    const current = new IntersectionObserver(entries=>{
      if (current!==observer || !active()) return;
      for (const row of entries) {
        const node=row.target, action=targets.get(node);
        if (!action || seen.has(action) || !node.isConnected || !dialog.contains(node) ||
            !row.isIntersecting || row.intersectionRatio<0.5) continue;
        const rect=row.intersectionRect;
        if (!rect.width || !rect.height ||
            !dialog.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))) continue;
        seen.add(action);
        targets.delete(node);
        current.unobserve(node);
        send(action);
      }
    },{threshold:0.5});
    observer=current;
    for (const node of targets.keys()) current.observe(node);
  }
  const remove=onShiftVisibility(refresh);
  window.addEventListener('focus',refresh);
  window.addEventListener('blur',refresh);
  refresh();
  return ()=>{
    stopped=true;
    observer?.disconnect();
    remove();
    window.removeEventListener('focus',refresh);
    window.removeEventListener('blur',refresh);
  };
}
