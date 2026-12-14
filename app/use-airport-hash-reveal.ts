'use client';
import {useEffect} from 'react';

/**
 * Lands an airport-page visit on the section a glance link names (#id).
 *
 * The browser's own fragment scroll gives up at load: none of these sections is in the server
 * HTML, they mount 0.7–1.4 s after `load` once the summary, flights and month data arrive
 * (Playwright trace at 390px, 2026-10-14), and content above them keeps arriving after that. So:
 * wait for the id, align it below the sticky header and airport menu, keep it aligned while the
 * page above it settles, and stop at the visitor's first scroll, tap or key, or after 8 s.
 * A closed <details> target (or ancestor) is opened, since the link promises its contents.
 * Only the ids the glance links use; any other hash keeps the browser's behaviour.
 */
const TARGETS=new Set(['destinations','today-changes','wait-times','airport-hourly-comparison','airport-forecast-title','airport-checkpoints-title','airport-departure-model-slot','airport-monthly-flights','airport-month-destinations','airport-route-passengers','airport-zone-countries','airport-concourse']);
const SETTLE_MS=8000;
const STOP_EVENTS=['wheel','touchstart','keydown','pointerdown'] as const;

/** Bottom edge of the sticky bars that will cover the top of the viewport after the scroll. */
function stickyOffset(){
 let bottom=0;
 for(const bar of document.querySelectorAll<HTMLElement>('.site-header, .airport-context-nav')){
  const style=getComputedStyle(bar);
  if((style.position==='sticky'||style.position==='fixed')&&bar.offsetHeight)bottom=Math.max(bottom,(parseFloat(style.top)||0)+bar.offsetHeight);
 }
 return bottom+8;
}

export function useAirportHashReveal(onlyId?:string){
 useEffect(()=>{
  let finish=()=>{},clickTimer:number|undefined;
  // Preserve old Korean links after the destination section moved to country flows.
  if(location.pathname==='/ko/airport'&&location.hash==='#airport-zone-countries'){
   const old=new URLSearchParams(location.search),scope=old.get('building')??old.get('terminal')??'all';
   const query=new URLSearchParams({mode:'zones',building:['all','T1','T2','CONCOURSE'].includes(scope)?scope:'all'}),date=old.get('date');
   if(date&&/^\d{4}-\d{2}-\d{2}$/.test(date))query.set('date',date);
   location.replace('/ko/airport-countries?'+query+'#airport-zone-countries');return;
  }
  const reveal=()=>{
   finish();
   const id=location.hash.slice(1);
   if(!TARGETS.has(id)||(onlyId&&id!==onlyId))return;
   let done=false,frame=0;
   const align=()=>{
    frame=0;if(done)return;
    const target=document.getElementById(id);if(!target)return;
    if(target instanceof HTMLDetailsElement)target.open=true;
    for(let parent=target.parentElement?.closest('details');parent;parent=parent.parentElement?.closest('details'))parent.open=true;
    const top=Math.max(0,Math.round(target.getBoundingClientRect().top+window.scrollY-stickyOffset()));
    if(Math.abs(window.scrollY-top)>2)window.scrollTo({top,behavior:'instant'});
   };
   const schedule=()=>{if(!done&&!frame)frame=requestAnimationFrame(align);};
   const mutations=new MutationObserver(schedule),sizes=new ResizeObserver(schedule);
   mutations.observe(document.body,{childList:true,subtree:true});sizes.observe(document.body);
   // A pending vinext Back/Forward restore may scroll after layout has settled.
   // Keep this passenger landing aligned until the existing user-input/8s stop.
   if(onlyId)window.addEventListener('scroll',schedule,{passive:true});
   const stop=()=>finish(),timer=window.setTimeout(stop,SETTLE_MS);
   for(const type of STOP_EVENTS)window.addEventListener(type,stop,{capture:true,passive:true});
   finish=()=>{
    if(done)return;done=true;cancelAnimationFrame(frame);mutations.disconnect();sizes.disconnect();window.clearTimeout(timer);
    if(onlyId)window.removeEventListener('scroll',schedule);
    for(const type of STOP_EVENTS)window.removeEventListener(type,stop,{capture:true});
   };
   schedule();
  };
  // Clicking an already-selected fragment does not emit hashchange.
  const onClick=(event:MouseEvent)=>{
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   const link=event.target instanceof Element?event.target.closest('a[href]'):null;
   if(!(link instanceof HTMLAnchorElement)||link.target||link.hasAttribute('download'))return;
   const url=new URL(link.href);
   if(url.origin!==location.origin||url.pathname!==location.pathname||url.search!==location.search||!TARGETS.has(url.hash.slice(1))||(onlyId&&url.hash.slice(1)!==onlyId))return;
   window.clearTimeout(clickTimer);
   clickTimer=window.setTimeout(reveal,0);
  };
  reveal();
  window.addEventListener('click',onClick);
  window.addEventListener('popstate',reveal);
  window.addEventListener('hashchange',reveal);
  return()=>{finish();window.clearTimeout(clickTimer);window.removeEventListener('click',onClick);window.removeEventListener('popstate',reveal);window.removeEventListener('hashchange',reveal);};
 },[onlyId]);
}
