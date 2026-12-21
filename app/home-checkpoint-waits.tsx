'use client';
import {useEffect,useRef} from 'react';
import type {LiveSummary} from './live-signals';
import type {Lang} from './retailpulse-data';
import type {AirportScope} from '../lib/airport-scope-preference';
import { WaitSettings } from './wait-settings';
import AirportCheckpointDeferred from './airport-checkpoint-deferred';
import {rankCurrentDepartureHallCheckpoints} from '../lib/airport-today-summary';
import {animateChoice} from './use-choice-motion';
import './home-checkpoint-waits.css';
import {CHECKPOINT_OFFICIAL_WAIT_URLS,homeCheckpointFallback} from '../lib/airport-home-wait';
import {kstStamp} from '../lib/demand-presentation';
import {checkpointMethodCopy,checkpointTimingCopy} from '../lib/checkpoint-method-copy';

/** Reuses the glance's existing summary and clock. No independent reads or polling. */
export function HomeCheckpointDetails({summary,now,lang,scope='all'}:{summary:LiveSummary|null|undefined;now:number;lang:Lang;scope?:AirportScope}){
 const root=useRef<HTMLDivElement>(null);
 // Concourse passengers use T1 departure checkpoints; all retains both terminals.
 const terminals:readonly ('T1'|'T2')[]=scope==='all'?['T1','T2']:[scope==='T2'?'T2':'T1'];
 const text={
  ko:{title:'출국장 배치도와 관측 기준',note:'보안검색·출국심사 포함 · 일부 추정'},
  en:{title:'Checkpoint maps and readings',note:'These times apply to departure checkpoints, not boarding gates.'},
  zh:{title:'安检口分布图与观测说明',note:'以下为出境安检口等候时间，不含登机口排队时间。'},
  ja:{title:'出国場の配置図と観測基準',note:'出国場の待ち時間です。搭乗口の待ち時間は含みません。'},
 }[lang];
 const rows=rankCurrentDepartureHallCheckpoints((summary?.airport?.congestion??[]).map(row=>({...row,waitTimeRaw:row.waitTimeRaw??null})));
 const fallbackCopy={
  ko:{prior:'현재 대기시간 미확인　마지막 관측',missing:'관측 시각 미확인',link:'공식 실시간 대기'},
  en:{prior:'Last observation',missing:'Observation time unavailable',link:'Official live wait'},
  zh:{prior:'最后观测',missing:'观测时间未确认',link:'官方实时等候'},
  ja:{prior:'最後の観測',missing:'観測時刻未確認',link:'公式のリアルタイム待ち時間'},
 }[lang];
 const fallbacks=summary===undefined?[]:terminals.flatMap(terminal=>{
  const fallback=homeCheckpointFallback(terminal,(rows[terminal]??[]).map(row=>({...row,freshness:row.freshness??'UNKNOWN'})),now);
  return fallback?[{terminal,...fallback}]:[];
 });
 const observationKey=(summary?.airport?.congestion??[]).map(row=>`${row.terminal}:${row.zone}:${row.observedAt}:${row.waitTimeRaw}:${row.waitTimeMinutes}:${row.freshness}`).join('|');
 useEffect(()=>{
  const node=root.current;if(!node||!window.IntersectionObserver)return;
  const stops:(()=>void)[]=[],observed=new Set<Element>();
  const observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){stops.push(animateChoice(entry.target,[{opacity:.5},{opacity:1}],900));observer.unobserve(entry.target);}});
  const discover=()=>{for(const mark of node.querySelectorAll('.checkpoint-schematic-reading[data-state="current"][data-wait-level="very-busy"] strong'))if(!observed.has(mark)){observed.add(mark);observer.observe(mark);}};
  discover();
  const changed=new MutationObserver(discover);changed.observe(node,{subtree:true,childList:true,attributes:true,attributeFilter:['data-state','data-wait-level']});
  return()=>{observer.disconnect();changed.disconnect();stops.forEach(stop=>stop());};
 },[observationKey,scope]);
 const charts=<div className="airport-checkpoint-schematics">{terminals.map(terminal=><AirportCheckpointDeferred key={terminal} terminal={terminal} rows={(rows[terminal]??[]).map(row=>({...row,freshness:row.freshness??'UNKNOWN'}))} now={now} lang={lang} showSeverity/>)}</div>;
 return <div className="home-checkpoint-details" ref={root}>
  {summary&&<details className="kt-diagrams">
    <summary>{text.title}</summary>
    <p className="home-checkpoint-note">{text.note}{lang!=='ko'&&<> {checkpointMethodCopy(lang)} {checkpointTimingCopy(lang)}</>}</p>
    {charts}
  </details>}
  {lang==='ko'&&<WaitSettings initial={scope==='CONCOURSE'?'T1':scope}/>}
  {fallbacks.map(({terminal,observedAt})=><p key={terminal} className="home-checkpoint-note" role="status" data-testid="home-checkpoint-official-fallback"><strong>{terminal}</strong>{' · '}{observedAt?<>{fallbackCopy.prior} <time dateTime={observedAt}>{kstStamp(observedAt)} KST</time></>:fallbackCopy.missing}{' · '}<a href={CHECKPOINT_OFFICIAL_WAIT_URLS[terminal]} target="_blank" rel="noopener noreferrer">{terminal} {fallbackCopy.link} ↗</a></p>)}
 </div>;
}
