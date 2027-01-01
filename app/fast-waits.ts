import {useMemo,useSyncExternalStore} from 'react';
import type {LiveSummary,LiveCongestionRow} from './live-signals';
import {checkpointLifetime} from '../lib/airport-congestion-observation';
import {summarizeCurrentBusiestDepartureHalls} from '../lib/airport-today-summary';

const listeners=new Set<()=>void>();
let snapshot={rows:[] as LiveCongestionRow[],now:0},due=0,busy=false,timer:ReturnType<typeof setTimeout>;
const current=()=>snapshot,empty=()=>null;
async function refresh(){
 clearTimeout(timer);
 if(!listeners.size||busy||document.hidden)return;
 if(due>Date.now()){timer=setTimeout(refresh,due-Date.now());return;}
 busy=true;
 try{
  const res=await fetch('/api/checkpoint-waits',{cache:'no-store',signal:AbortSignal.timeout(9000)});
  if(!res.ok)throw Error();
  const data=await res.json();
  if(!Array.isArray(data.rows)||!Number.isFinite(data.refreshMs))throw Error();
  due=Date.now()+Math.max(30000,Math.min(180000,data.refreshMs));
  snapshot={rows:data.rows,now:Date.now()};
  listeners.forEach(update=>update());
 }catch{due=Date.now()+90000;}
 finally{busy=false;if(listeners.size&&!document.hidden)timer=setTimeout(refresh,Math.max(1000,due-Date.now()));}
}
function subscribe(update:()=>void){
 if(location.origin!=='https://koretaildata.com')return ()=>{};
 listeners.add(update);
 if(listeners.size===1){
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('pageshow',refresh);
  window.addEventListener('online',refresh);
  void refresh();
 }
 return ()=>{
  listeners.delete(update);
  if(!listeners.size){
   clearTimeout(timer);
   document.removeEventListener('visibilitychange',refresh);
   window.removeEventListener('pageshow',refresh);
   window.removeEventListener('online',refresh);
  }
 };
}
const skip=()=>()=>{};
export function useFastWaits(value:LiveSummary|null|undefined){
 const today=value?.dayRelation==='TODAY';
 const latest=useSyncExternalStore(today?subscribe:skip,current,empty);
 return useMemo(()=>{
  if(!today||!latest?.rows.length||!value)return value;
  let congestion=value.airport.congestion??[];
  const now=Math.max(latest.now,Date.parse(value.generatedAt));
  for(const t of ['T1','T2']){
   const batch=latest.rows.filter(r=>r.terminal===t);
   const stamp=Date.parse(batch[0]?.observedAt);
   if(!Number.isFinite(stamp)||stamp>now||now-stamp>1200000||
    congestion.some(r=>r.terminal===t&&Date.parse(r.observedAt)>=stamp))continue;
   congestion=congestion.filter(r=>r.terminal!==t).concat(batch.map(r=>now-stamp>checkpointLifetime(r)?
    {...r,freshness:'STALE' as const,collectionStatus:'STALE'}:r));
  }
  if(congestion===value.airport.congestion)return value;
  const winners=summarizeCurrentBusiestDepartureHalls(
   congestion.filter(r=>r.freshness==='LIVE').map(r=>({...r,waitTimeRaw:r.waitTimeRaw??null})));
  const currentBusiestDepartureHallByTerminal=Object.fromEntries(Object.entries(winners).map(([t,row])=>[t,{...row,freshness:'LIVE' as const}]));
  return {...value,airport:{...value.airport,congestion,currentBusiestDepartureHallByTerminal}};
 },[today,latest,value]);
}
