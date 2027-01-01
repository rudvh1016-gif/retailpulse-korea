'use client';
import {T2Dates} from './t2-dates';
import {periodKey,type Period} from '../lib/t2-period';
import { useMemo, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  comparisonClock, scheduledDay,
  settledCloseDay,
  closeHeadline,
  count,
  flightLines,
  longDate,
  scopes,
  gateExclusion, shortDate,
  type Brief,
  type Forecast,
  type CloseScope,
  type CloseDay,
} from '../lib/airport-close';
import { type IntegrationReply,completeMonth,integrationDates,monthLabel,passengerBreakdown,closePair,dayCounts,monthCounts,partialMetrics,dayWindow,monthWindow,compare,topRoute,changeLabel,percent,closeText,reportDetail,display,locations,units } from '../lib/close-window';
import { previousFlightMonth,type AirportFlightMonth } from '../lib/airport-monthly-metrics';

import { GlanceIcon, SheetClose } from './glance-icons';
import {onShiftVisibility,shiftUncovered} from '../lib/shift-visibility';
import {comparisonState,observeIntegration} from '../lib/close-exposure';
import type {FeatureAction} from '../lib/feature-catalog';
import {trackAction,trackFeature} from '../lib/personal-analytics';
import {useAnalyticsConsent} from './analytics-consent';
import {checkedHours} from '../lib/airport-panel-health.mjs';
import {recoverPanel} from '../lib/recover-panel';
import { InkStar } from './ink-star';
import { tracking } from '../lib/close-zones';
import {readStoredJson} from '../lib/read-stored-json';
import { kstNowIsoOf, shiftKstDay } from '../lib/kst';

const label = (scope: CloseScope) => (scope === 'all' ? '전체' : scope);
const endpoint = '/api/live/airport-close';
const dailyEndpoint=endpoint+'?basis=today';
// Only public report reads. Keep a pending request alive across quick tab changes.
// A manual retry skips the prefetch and the browser's cached response.
const pending=new Map<string,Promise<unknown>>();
function reportRead<T>(path:string,day:string,retry=false){
 const key=day+'/'+path;
 if(!retry&&pending.has(key))return pending.get(key) as Promise<T>;
 const task=readStoredJson<T>(path,retry?{cache:'reload'}:{},9000)
  .finally(()=>{if(pending.get(key)===task)pending.delete(key)});
 pending.set(key,task);
 return task;
}
// Cache just one verified public day per document, never a waiting or partial response.
let lastBrief:{value:Brief;expires:number}|undefined;
let early:{day:string;expires:number;task:Promise<Brief>}|undefined;
export function primeClose(){
 const {day,waiting}=comparisonClock(new Date().toISOString());
 if(waiting)return;
 const task=reportRead<Brief>(dailyEndpoint,day);
 early={day,expires:Date.now()+10000,task};
 void task.catch(()=>{if(early?.task===task)early=undefined});
}
async function load<T extends Brief | Forecast>(path: string, day: string, signal: AbortSignal, force=false) {
  const primed=!force&&path===dailyEndpoint&&early?.day===day&&early.expires>Date.now()?early.task:null;
  // Hydration can mount the same home card twice, even after a fast response.
  // Keep the initial task for that handoff only. Never extend it on reuse.
  if(path===dailyEndpoint&&early){
    if(primed)early.expires=Math.min(early.expires,Date.now()+2000);
    else early=undefined;
  }
  const value = await (primed??reportRead<T>(path,day,force)) as T;
  if(signal.aborted)throw Error("cancelled");
  if (value.day !== day || !Array.isArray(value.days) || value.days.length !== 3) throw Error('not-ready');
  return value;
}
function useBrief(today: string, open: boolean) {
  const [data, setData] = useState<Brief | null>(null);
  const [pax, setPax] = useState<Forecast | null>(null);
  const [failed, setFailed] = useState(false);
  const [paxFailed, setPaxFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const recentHours=useRef({key:'',expires:0});
  const [hoursVersion, setHoursVersion] = useState(0);
  const day = today;
  const manualDay=useRef('');
  const checkedOnce=useRef('');
  const refresh = () => setVersion((v) => v + 1);
  const reload = () => {manualDay.current=day;refresh()};
  const retryHours = () => setHoursVersion((v) => v + 1);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number,
      expires = 0;
    function schedule(ms: number) {
      expires = Date.now() + ms;
      timer = window.setTimeout(() => {
        if (!document.hidden) refresh();
      }, ms);
    }
    const wake = (e: Event) => {
      if (!document.hidden && expires && (Date.now() >= expires || e.type === 'online')) {
        expires = 0;
        refresh();
      }
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pageshow', wake);
    window.addEventListener('online', wake);
    const clock = comparisonClock(new Date().toISOString());
    function afterFailure(){
      const first=checkedOnce.current!==day;
      checkedOnce.current=day;
      schedule(Math.min(first?32000:300000,Math.max(100,clock.next-Date.now()+100)));
    }
    const remaining = clock.next - Date.now() + 100;
    queueMicrotask(() => {
      if (signal.aborted) return;
      setFailed(false);
      if (!clock.waiting) setData(prev=>prev?.waiting?null:prev);
    });
    if (clock.day !== day) {
      queueMicrotask(() => {
        if (!signal.aborted) setData(null);
      });
      schedule(60000);
    } else if (clock.waiting) {
      queueMicrotask(() => {
        if (!signal.aborted) setData({ day, days: [], waiting: true });
      });
      schedule(remaining);
    } else {
      const timeout = window.setTimeout(() => {
        controller.abort();
        setFailed(true);
        afterFailure();
      }, 12000);
      signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
      const cached=version===0 && lastBrief?.value.day===day && lastBrief.expires>Date.now()?lastBrief.value:null;
      const force=manualDay.current===day;
      manualDay.current='';
      const request=cached?Promise.resolve(cached):load<Brief>(dailyEndpoint,day,signal,force);
      request
        .then((result) => {
          if (signal.aborted) return;
          if (Date.now() >= clock.next || result.days.some((d, i) => d.day !== clock.keys[i]))
            throw Error('stale');
          const complete = !result.days[0].issue && result.days.slice(1).every(settledCloseDay);
          // One quick recovery just after the 30s partial cache expires, then
          // return to the normal interval. Never poll when the tab is hidden.
          const missing=!!result.days[0].issue || !settledCloseDay(result.days[1]);
          const recheck=missing&&checkedOnce.current!==day;
          checkedOnce.current=missing?day:'';
          setData(result);
          if(!cached)lastBrief=complete?{value:result,expires:Math.min(clock.next,Date.now()+60000)}:undefined;
          schedule(Math.min(complete ? 3600000 : recheck ? 32000 : 300000, Math.max(100, clock.next - Date.now() + 100)));
        })
        .catch(() => {
          if (!signal.aborted) {
            setFailed(true);
            afterFailure();
          }
        })
        .finally(() => window.clearTimeout(timeout));
    }
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pageshow', wake);
      window.removeEventListener('online', wake);
    };
  }, [day, version]);
  const active = data?.day === day ? data : null;
  const needsHours = open && !comparisonClock(new Date().toISOString()).waiting;
  useEffect(() => {
    if (!needsHours) return;
    const key=day+'/'+hoursVersion+'/'+version;
    if(recentHours.current.key===key&&recentHours.current.expires>Date.now())return;
    let retry=false;
    return recoverPanel(async signal=>{
      try{
        let result=await load<Forecast>(dailyEndpoint+'&view=hours',day,signal,retry);
        if(signal.aborted)return true;
        const days=checkedHours(result);
        if(!days)throw Error('INVALID_HOURS');
        result={...result,days};
        const complete=result.days.every(d=>d.T1&&d.T2);
        setPax(prev=>{
          if(prev?.day!==day||complete)return result;
          // Only fill same-date gaps. Do not mix dates or replace a verified terminal with null.
          return {...result,days:result.days.map((d,i)=>({T1:d.T1??prev.days[i].T1,T2:d.T2??prev.days[i].T2}))};
        });
        setPaxFailed(false);
        if(complete)recentHours.current={key,expires:Date.now()+60000};
        return complete;
      }catch(error){
        if(!signal.aborted)setPaxFailed(true);
        throw error;
      }finally{retry=true;}
    });
  }, [needsHours, day, hoursVersion, version]);
  return { data: active, pax: pax?.day === day ? pax : null, failed, paxFailed, reload, retryHours };
}
function RouteLead({route}:{route:NonNullable<ReturnType<typeof topRoute>>}){
 const {side,name,delta,other,bars}=route;
 return <span className="ac-route"><span>
  <span className="ac-headline">{locations[side]} {name} <span data-tone={delta>0?'up':'down'}>{changeLabel(delta)}</span></span>
  <span className="ac-opposite">{locations[1-side]} {name} <span data-tone={other>0?'up':other<0?'down':'flat'}>{changeLabel(other)}</span></span>
 </span>
 <span className="ac-bars" role="img" aria-label={'노선별로 두 구역 중 변화가 큰 구역. '+bars.map(b=>b.name+' '+locations[b.side]+' '+changeLabel(b.delta)).join(', ')}>
  {bars.map(b=><span key={b.name} data-highlight={b.name===name||undefined}
   style={{height:Math.abs(b.delta/delta)*100+'%'}}/>)}
 </span></span>;
}

function unavailable(day?:CloseDay) {
  if(day?.issue==='invalid')return '출발편 집계에 오류가 있어요';
  if(day?.issue==='incomplete')return '전일 마감 수집이 끝나지 않았어요';
  return '오늘 출발 예정편 확인 중';
}
function lastCollection(stamp?:string) {
  if(!stamp||!Number.isFinite(Date.parse(stamp)))return null;
  const kst=kstNowIsoOf(stamp);
  return '마지막 수집 '+shortDate(kst.slice(0,10))+' '+kst.slice(11,16);
}
function Lead({ home }: { home: ReturnType<typeof flightLines> }) {
  const { title, details } = closeHeadline(home);
  if (home.result.now === null) return null;
  if (!title) return <>비교일 자료가 없어요</>;
  return (
    <>
      <span className="ac-headline">
        전일 대비 출발편 <span className="ac-move" data-tone={title.tone}>{title.text}</span>
      </span>
      {details.length > 0 && (
        <span className="ac-breakdown">
          {details.map((part) => (
            <span className="ac-move" key={part.label}>
              {part.label} <span data-tone={part.tone}>{part.text}</span>
            </span>
          ))}
        </span>
      )}
    </>
  );
}
type PassengerBase='prior'|'week';
const people=(n:number|null)=>n===null?'확인 중':count(Math.round(n))+'명';
type PassengerData=ReturnType<typeof passengerBreakdown>;
function PassengerHighlights({data,prior}:{data:PassengerData;prior:boolean}){
 const {peak,biggest,total}=data;
 return <div className="kr-highlights">
   <div><small>시간당 여객 최다</small><strong>{peak?.label??(total.now===0?'해당 없음':'확인 중')}</strong>
    {peak&&<span>{people(peak.average)} {peak.delta.pct&&<b data-tone={peak.delta.tone}>({peak.delta.pct})</b>}</span>}</div>
   <div><small>{data.integration==='custom'?'기준 기간':data.integration?'통합 전':data.monthly?'전월':prior?'전일':'전주'} 대비 최대 변화</small>
    <strong>{!biggest?'확인 중':biggest.delta.value?biggest.label:'변동 없음'}</strong>
    {biggest&&!!biggest.delta.value&&<span data-tone={biggest.delta.tone}>{biggest.delta.signed}명{biggest.delta.pct&&<b> ({biggest.delta.pct})</b>}</span>}
   </div>
  </div>;
}
function PassengerTable({rows,prior,monthly=false,integration=false}:{rows:PassengerData['rows'];prior:boolean;monthly?:boolean;integration?:boolean|'custom'}){
 return <table aria-label="시간대별 출국 예상 여객과 증감">
    <thead><tr><th>시간대</th><th>{monthly?'일평균':'예상 여객'}</th><th>{integration==='custom'?'기준':integration?'통합 전':monthly?'전월':prior?'전일':'전주'} 대비</th><th>증감률</th></tr></thead>
    <tbody>{rows.map(({label,now,delta:d})=><tr key={label}>
     <th scope="row">{label}</th><td>{now===null?'—':people(now)}</td>
     <td data-tone={d.tone} aria-label={d.value===null?'확인 중':people(Math.abs(d.value))+' '+d.verb}>{d.value===null?'—':d.signed+'명'}</td>
     <td data-tone={d.tone}>{d.pct??'—'}</td>
    </tr>)}</tbody>
   </table>;
}
const passengerChange=(d:PassengerData['delta'])=>d.value===null?'비교 확인 중':d.signed+'명'+(d.pct?' ('+d.pct+')':'');
function passengerText(data:PassengerData|null,expanded:boolean){
 if(!data||data.total.now===null)return '시간대별 출국 예상 여객 확인 중';
 const {total,delta,peak,biggest,rows,monthly}=data;
 const base=data.integration==='custom'?'기준 기간':data.integration?'통합 전':monthly?'전월':'전일';
 const join=(...parts:string[])=>parts.map(v=>v.replaceAll(' ','\u00a0')).join(' · ');
 return [
  '출국 예상 여객 (환승 제외)',
  join((monthly?'일평균 ':'하루 ')+people(total.now),base+' 대비 '+passengerChange(delta)),
  peak&&join('시간당 최다 '+peak.label,'평균 '+people(peak.average)+(peak.delta.pct?' ('+peak.delta.pct+')':'')),
  !biggest?'시간대별 증감 확인 중':biggest.delta.value?join(base+' 대비 최대 변화 '+biggest.label,passengerChange(biggest.delta)):'전 시간대 변동 없음',
  ...(expanded?rows.map(r=>join(r.label+' '+people(r.now),passengerChange(r.delta))):[]),
 ].filter(Boolean).join('\n');
}
function PassengerReport({data,expanded,toggle,retry,failed}:{data:PassengerData|null;expanded:boolean;toggle:()=>void;retry:()=>void;failed:boolean}){
 if(!data||data.total.now===null)return <div className="kr-missing" role="status">시간대별 출국 예상 여객 확인 중 {(failed||data)&&<button onClick={retry}>다시 확인</button>}</div>;
 const {total,delta,rows,monthly}=data;
 return <section className="kr-hour-report" aria-label="시간대별 출국 예상 여객">
  <button type="button" aria-expanded={expanded} onClick={toggle}>
   <strong>{monthly?'시간대별 일평균 여객':'시간대별 예상 여객'}</strong><span>{expanded?'접기':'6개 구간 보기'}<GlanceIcon name="right" size={16}/></span>
  </button>
  <div className="kr-hour-total"><strong>{people(total.now)}</strong>
   <b data-tone={delta.tone}>{passengerChange(delta)}</b><small>환승 제외</small>
  </div>
  <PassengerHighlights data={data} prior/>
  {expanded&&<div className="kr-pax-list"><PassengerTable rows={rows} prior monthly={monthly} integration={data.integration}/></div>}
 </section>;
}
function PassengerView({forecast,scope,base,setBase,failed,retry}:{
 forecast:Forecast|null;scope:CloseScope;base:PassengerBase;setBase:(base:PassengerBase)=>void;failed:boolean;retry:()=>void;
}){
 if(!forecast)return <div className="kr-card kr-missing" role="status">
  {failed?'시간대별 여객 자료를 불러오지 못했어요.':'출국 예상 여객 확인 중'}
  {failed&&<button onClick={retry}>다시 확인</button>}
 </div>;
 const data=passengerBreakdown(forecast,scope,base);
 const {rows,total,delta}=data;
 const prior=base==='prior';
 const missing=total.now===null||total[base]===null;
 const compared=shortDate(shiftKstDay(forecast.day,prior?-1:-7));
 return <div className="kr-passengers">
  <div className="kr-base" role="group" aria-label="여객 비교 기준">
   <button aria-pressed={prior} onClick={()=>setBase('prior')}>전일 · {shortDate(shiftKstDay(forecast.day,-1))}</button>
   <button aria-pressed={!prior} onClick={()=>setBase('week')}>전주 같은 요일 · {shortDate(shiftKstDay(forecast.day,-7))}</button>
  </div>
  <section className="kr-card kr-pax-total" aria-label="출국 예상 여객">
   <div className="kr-line"><strong>{longDate(forecast.day)} 출국 예상</strong><small>환승 제외</small></div>
   <div className="kr-pax-number"><strong>{people(total.now)}</strong>
    {delta.value!==null&&<b data-tone={delta.tone}>{passengerChange(delta)}</b>}
   </div>
   <small>{compared} 출국 예상 {people(total[base])}</small>
  </section>
  <PassengerHighlights data={data} prior={prior}/>
  <section className="kr-card kr-pax-list">
   <div className="kr-line"><strong>시간대별 예상 여객</strong><small>구간 합계</small></div>
   <PassengerTable rows={rows} prior={prior}/>
  </section>
  {missing&&<p className="kr-missing" role="status">일부 시간대의 자료를 확인 중이에요. <button onClick={retry}>다시 확인</button></p>}
 </div>;
}

type MonthReply={month:string;months:string[];data?:{months:AirportFlightMonth[]};calculatedAt?:string;lastPreparedAt?:string};
export type CloseMonth={month:string;status:string;data:{months:AirportFlightMonth[]}|null;calculatedAt:string|null;months?:string[]};
function useMonths(today:string,month:string|null,prepared?:CloseMonth,selection?:Period){
 const [reply,set]=useState<MonthReply & {forDay:string}>();
 const recent=useRef({key:'',expires:0});
 const freshMonth=useRef({key:'',expires:0});
 const freshHours=useRef({key:'',expires:0});
 const home=useRef<{value:CloseMonth;expires:number}|null>(null);
 useEffect(()=>{
  home.current=prepared?.status==='READY'?{value:prepared,expires:Date.now()+60000}:null;
 },[prepared]);
 const [review,setReview]=useState<IntegrationReply>();
 const [forecast,setForecast]=useState<Forecast>();
 const [hoursFailed,setHoursFailed]=useState('');
 const [attempt,retry]=useState(0);
 const [failed,setFailed]=useState('');
 const range=selection?periodKey(selection):'';
 const key=today+'/'+month+'/'+range;
 const requested=useRef('');
 const integrationPath=endpoint+'?view=t2-integration&end='+shiftKstDay(today,-1)+(range?'&period='+range:'');
 const intent=useRef<{path:string;expires:number;task:Promise<IntegrationReply>}|null>(null);
 function startIntegration(){
  if(review?.day===shiftKstDay(today,-1)&&(review.period??'')===range)return;
  const task=reportRead<IntegrationReply>(integrationPath,today);
  intent.current={path:integrationPath,expires:Date.now()+2000,task};
  void task.catch(()=>{});
 }
 useEffect(()=>{
  if(!month)return;
  // A retry bypasses reuse for this request only, never for later selections.
  const force=requested.current===key;
  requested.current='';
  if(!force&&recent.current.key===key&&recent.current.expires>Date.now())return;
  // Each endpoint owns its retries. A failed passenger read never repeats the month query.
  function watch<T>(read:()=>Promise<T>,apply:(data:T)=>boolean,fail:(key:string)=>void){
   return recoverPanel(async signal=>{
    try{
     const data=await read();
     return signal.aborted||apply(data);
    }catch(error){
     if(!signal.aborted)fail(key);
     throw error;
    }
   });
  }
  if(month==='integration'){
   const end=shiftKstDay(today,-1);
   const started=intent.current;
   intent.current=null;
   let primed=!force&&started?.path===integrationPath&&started.expires>Date.now()?started.task:null;
   return watch(()=>{
    const task=primed??reportRead<IntegrationReply>(integrationPath,today,force);
    primed=null;
    return task;
   },data=>{
    if((data.period??'')!==range||data.day!==end||data.windows?.length!==2||data.forecast?.day!==end||data.forecast.days?.length!==2)throw Error();
    const days:Forecast["days"]=checkedHours(data.forecast,true)??[{T1:null,T2:null},{T1:null,T2:null}];
    setReview({...data,forecast:{...data.forecast,days}});
    setFailed('');
    const ready=data.windows.every(Boolean)&&days.every(d=>d.T2);
    recent.current={key,expires:ready?Date.now()+60000:0};
    return ready||!!range;
   },setFailed);
  }
  const pair=closePair(today,month);
  if(!pair)return;
  const [end]=pair;
  const stops:Array<()=>void>=[];
  if(force||freshHours.current.key!==key||freshHours.current.expires<=Date.now()){
   stops.push(watch(()=>reportRead<Forecast>(endpoint+'?view=month-hours&month='+month+'&end='+end,today,force),data=>{
    const days:Forecast["days"]|null=checkedHours(data,true);
    if(data.day!==end||!days)throw Error();
    setForecast({...data,days});
    setHoursFailed('');
    const ready=days.every(d=>d.T1&&d.T2);
    freshHours.current={key,expires:ready?Date.now()+60000:0};
    return ready;
   },setHoursFailed));
  }
  if(force||freshMonth.current.key!==key||freshMonth.current.expires<=Date.now()){
   const complete=(r:CloseMonth|MonthReply)=>pair.every(date=>completeMonth(r.data?.months?.find(m=>m.month===date.slice(0,7)),date));
   const cached=home.current;
   const useHome=!force&&cached&&cached.expires>Date.now()&&cached.value.month===month&&complete(cached.value);
   stops.push(watch<MonthReply>(()=>useHome?Promise.resolve({...cached.value,months:cached.value.months??[],data:cached.value.data??undefined,calculatedAt:cached.value.calculatedAt??undefined})
    :reportRead<MonthReply>('/api/live/airport-months?month='+month,today,force),r=>{
    if(r.month!==month)throw Error();
    set({...r,forDay:today});
    setFailed('');
    const ready=complete(r);
    freshMonth.current={key,expires:ready?(useHome?cached.expires:Date.now()+60000):0};
    return ready;
   },setFailed));
  }
  return ()=>stops.forEach(stop=>stop());
 },[month,key,today,attempt,integrationPath,range]);
 return {startIntegration,review:month==='integration'&&review?.day===shiftKstDay(today,-1)&&(review.period??'')===range?review:undefined,forecast,hoursFailed:hoursFailed===key,reply:reply?.month===month&&reply.forDay===today?reply:undefined,available:reply?.months??[],error:failed===key,retry:()=>{requested.current=key;setFailed('');setHoursFailed('');retry(n=>n+1)}};
}
const tint=(n:number)=>n>0?'up':n<0?'down':'flat';
function Movement({n,prior}:{n:number;prior:number}){
 const rate=percent(n,prior);
 const label=changeLabel(n);
 return <b data-tone={tint(n)} aria-label={label+' · '+(prior>0?rate.replace('△ ','감소 '):'비교 기준 0편')}>
  {display(n)}<small> ({rate})</small>
 </b>;
}
export function AirportClose({scope,today,prepared,flights,collected,scan}:{scan?:import('../lib/airport-close').CurrentScan;flights?:Parameters<typeof scheduledDay>[1];collected?:string|null;scope:CloseScope;today:string;prepared?:CloseMonth}){
 const [view,setView]=useState<'closed'|'choose'|'summary'|'report'|'passengers'>('closed');
 const [period,setPeriod]=useState('day');
 const [tab,setTab]=useState(scope);
 const [expanded,setExpanded]=useState(false);
 const [base,setBase]=useState<PassengerBase>('prior');
 const [copied,setCopied]=useState('');
 const [manual,setManual]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 const card=useRef<HTMLButtonElement>(null);
 const seen=useRef(false);
 const t2Seen=useRef(new Set<FeatureAction>());
 const {ready:consentReady,enabled,permitted}=useAnalyticsConsent();
 useEffect(()=>{
  const button=card.current;
  if(!button||!consentReady||!enabled||!permitted||seen.current||typeof IntersectionObserver==='undefined')return;
  const observer=new IntersectionObserver(([entry])=>{
   if(!seen.current&&entry.intersectionRatio>=.5&&shiftUncovered()){
    seen.current=true;
    trackAction('close_seen');
    observer.disconnect();
   }
  },{threshold:.5});
  const observe=()=>{observer.disconnect();if(!seen.current&&shiftUncovered())observer.observe(button)};
  observe();
  const stop=onShiftVisibility(observe);
  return ()=>{observer.disconnect();stop()};
 },[consentReady,enabled,permitted]);
 const open=view!=='closed',report=view==='report',passengers=view==='passengers',daily=period==='day',reading=report||passengers||view==='summary';
 const day=today,yesterday=shiftKstDay(today,-1),current=today.slice(0,7),last=previousFlightMonth(current);
 const {data,pax,failed,paxFailed,reload,retryHours}=useBrief(today,reading&&daily);
 const currentFlights=useMemo(()=>flights?scheduledDay(today,flights,collected,scan):null,[today,flights,collected,scan]);
 const dayLabel=shortDate(today).replace('/0','/'),priorLabel=shortDate(yesterday).replace('/0','/');
 const ready=data&&!data.waiting&&data.days.length===3?{...data,days:data.days.map((row,i)=>{
  const d=i===0&&currentFlights?currentFlights:row;
  return !d.flights&&d.assigned?{...d,flights:d.assigned.flights}:d})}:null;
 const excluded=ready?.days.slice(0,2).flatMap(d=>d.assigned?[shortDate(d.day)+' 미배정 '+count(d.assigned.excluded)+'편 제외']:[]).join(' · ');
 const route=ready&&!gateExclusion(ready.days,scope)?topRoute(ready.days,scope):null;
 const home=ready?flightLines(ready,scope):null;
 const emptyDay=ready?.days.slice(0,2).find(d=>!d.flights);
 const lastRead=lastCollection(emptyDay?.retrievedAt);
 const dailyIssue=failed?'전일 비교를 불러오지 못했어요':emptyDay?.day===yesterday&&!emptyDay.issue?'전일 마감 확인 중':unavailable(emptyDay);
 const [chosen,select]=useState<{today:string;value?:Period}>();
 const custom=chosen?.today===today&&reading&&period==='integration'?chosen.value:undefined;
 const month=useMonths(today,reading&&!daily?period:null,prepared,custom);
 const pair=closePair(today,period);
 const mtd=period===current,first=today.endsWith('-01');
 const initial=integrationDates(today),dates=custom??initial,integration=period==='integration';
 const before=dates?shortDate(dates.start).replace('/01','/1')+'~'+shortDate(dates.before):'';
 const after=dates?shortDate(dates.launch)+'~'+shortDate(dates.end):'';
 const afterName=custom?'비교 기간':dates&&yesterday.slice(0,7)===dates.launch.slice(0,7)?'통합 후 MTD':'통합 후 누적';
 const periodTitle=integration?after:daily?'':monthLabel(today,period);
 const cohort=month.review?.cohort??'항공사별 분류 확인 중';
 const scopeTab=integration?'T2':tab;
 const source=integration?month.review?.forecast:daily?pax:month.forecast?.day===pair?.[0]?month.forecast:null;
 const hours=source&&!passengers&&reading?passengerBreakdown(source,scopeTab,'prior',!daily,custom?'custom':integration):null;
 const hourBlock=<PassengerReport data={hours} expanded={expanded} toggle={()=>setExpanded(!expanded)} failed={daily?paxFailed:month.hoursFailed} retry={daily?retryHours:month.retry}/>;
 const peak=hours?.peak;
 const passengerEntry=<button type="button" className="kr-pax-entry" onClick={()=>{trackAction('close_hours');setView('passengers')}}>
       <svg width="22" height="22" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 20V12m5 8V4m6 16V8m5 12V16"/></svg>
       <span><strong>시간대별 예상 여객</strong><small>{peak?peak.label+' 최다 · 시간당 '+people(peak.average):'전일과 전주 같은 요일 비교'}</small></span>
       <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="m7 4 5 5-5 5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>;
 const periods=[...new Set([...(first?[]:[current]),last,previousFlightMonth(last),...month.available.filter(k=>month.available.includes(previousFlightMonth(k))&&k<current)])].sort().reverse();
 const windows=!reading?undefined:integration?month.review?.windows:daily?ready?.days.slice(0,2).map(d=>dayWindow(d,tab)):pair?.map(end=>monthWindow(month.reply?.data?.months.find(m=>m.month===end.slice(0,7)),end,tab));
 const stats=windows?.[0]&&windows[1]?compare(windows[0],windows[1]):null;
 const counts=stats||!reading?undefined:integration?windows?.map(w=>w&&{total:w.total/w.days,area:w.area.map(n=>n/w.days)}):
  daily?ready?.days.slice(0,2).map(d=>dayCounts(d,tab)):
  pair?.map(end=>monthCounts(month.reply?.data?.months.find(m=>m.month===end.slice(0,7)),end,tab));
 const metrics=partialMetrics(counts?.[0],counts?.[1]);
 const loading=!stats&&!metrics.length&&!(daily?data?.waiting||failed||ready:month.error||month.reply||month.review);
 const canReport=!loading&&(!!stats||!!metrics.length||hours?.total.now!=null);
 const asOf=daily?undefined:integration?month.review?.asOf:month.reply?.calculatedAt??month.reply?.lastPreparedAt;
 const reference=custom?custom.start+'~'+custom.before+' 대비':integration?before+' 대비':daily?priorLabel+' 대비':monthLabel(today,previousFlightMonth(period))+' 대비';
 const omitted=daily&&ready?gateExclusion(ready.days,scopeTab):
  integration&&month.review?.unverifiedGates?'두 기간 탑승구 미확인\u00a0'+count(month.review.unverifiedGates)+'편':'';
 const routeCount=daily&&currentFlights?.flights?(['T1','T2'] as const).reduce((sum,k)=>{
  const f=currentFlights.flights?.[k];
  return sum+(scopeTab==='all'||scopeTab===k?f?.routeCount??f?.total??0:0);
 },0):0;
 const scopeNote=(routeCount&&stats&&routeCount!==stats.current?'오늘 구역·노선은 수집 목록 '+count(routeCount)+'편 기준 · ':'')+'중앙은 양쪽에 포함'+(scopeTab==='T2'?'':' · T1 구역은 본관 기준')+(omitted?' · '+omitted+' 구역 비교에서만 제외':'');
 const caption=integration?'T2 대한항공·아시아나 통합 변화':daily?longDate(day)+' 예정':periodTitle+' · 일평균';
 const detail=stats&&report?reportDetail(stats):null;
 const lines=stats&&detail?closeText(stats,caption+' · '+(integration?afterName+' '+(custom?custom.launch+'~'+custom.end:after)+' 일평균':label(tab))+' · '+reference,!daily,detail,scopeNote):[];
 const missing=metrics.length?(metrics[0].delta===null?(emptyDay?.issue?dailyIssue:'비교일 출발편 확인 중'):metrics.length<3?'구역별 배정 확인 중':'목적지별 증감 확인 중'):daily&&ready?dailyIssue:'출발편 집계 확인 중';
 if(report&&!stats&&canReport){
  lines.push(caption+' · '+label(scopeTab)+' · '+reference,
   ...metrics.map(r=>[r.name,units(r.now),r.label,r.rate==='—'?'':'('+r.rate+')'].filter(Boolean).join('\u00a0')),missing);
  if(metrics.length>1)lines.push(scopeNote);
 }
 if(daily&&currentFlights?.retrievedAt)lines.push('당일 수집 운항편 기준 · 결항 제외 · '+kstNowIsoOf(currentFlights.retrievedAt).slice(11,16)+' 수집');
 if(daily&&excluded)lines.push('터미널 배정 확인분 기준 · '+excluded);
 if(report)lines.splice(stats?2:lines.length,0,passengerText(hours,expanded));
 if(report&&integration&&stats)lines.push('대한항공·아시아나 운항편 · 일평균 증감\n'+cohort,'출발편과 여객은 T2 전체 기준. 기간 차이가 통합 효과만을 뜻하지는 않아요.');
 if(report&&daily&&tracking(day)&&tab==='T2'&&pax?.baseline)lines.push(pax.baseline);
 if(report&&!daily&&stats)lines.push('구역·목적지 미확인 편은 노선 비교에서 제외.');
 const text=lines.filter(Boolean).join('\n\n');
 const close=()=>setView('closed');
 const back=()=>setView(report||passengers?'summary':reading?'choose':'closed');
 function choose(p:string){if(p==='integration'){t2Seen.current.clear();select(undefined)}trackAction(p==='day'?'close_daily':p==='integration'?'close_t2':'close_monthly');setExpanded(false);setBase('prior');setPeriod(p);setView('summary');setCopied('');setManual('')}
 useEffect(()=>{
  const el=dialog.current;if(!open||!el)return;
  const saved=document.body.style.overflow;
  document.body.style.overflow='hidden';el.showModal();el.querySelector('h2')?.focus({preventScroll:true});
  return ()=>{el.close();document.body.style.overflow=saved};
 },[open]);
 useEffect(()=>{
  const el=dialog.current;
  if(!el?.open)return;
  el.querySelector('.kr-scroll')?.scrollTo(0,0);
  // Keep keyboard focus in the dialog when the action that opened this view unmounts.
  if(!el.contains(document.activeElement))el.querySelector('h2')?.focus({preventScroll:true});
 },[period,tab,view,custom]);
 const exposure=view==='choose'&&dates?'t2_option_seen':view==='summary'&&integration
  ?comparisonState(!!stats,loading,canReport,month.error):null;
 const airlines=!!month.review?.cohort;
 useEffect(()=>{
  const el=dialog.current;
  if(!el||!exposure||!consentReady||!enabled||!permitted)return;
  return observeIntegration(el,exposure,airlines,t2Seen.current,trackAction);
 },[exposure,airlines,consentReady,enabled,permitted]);
 async function copy(){
  try{await navigator.clipboard.writeText(text);setCopied(text);trackAction('close_copy');if(integration)trackAction('t2_copy')}catch{setManual(text)}
 }
 return <>
  <button ref={card} type="button" className="ac-notice" aria-haspopup="dialog" onClick={()=>{if(!open){t2Seen.current.clear();trackFeature('airport_close','open');setTab(scope);setView('choose')}}}>
   <span className="ac-first"><span className="inktitle"><InkStar/>공항 마감 리포트</span><span className="ac-action">전일 · 월별</span></span>
   <span className="ac-summary" key={scope}>{route?<RouteLead route={route}/>:emptyDay?.issue?dailyIssue:home?.result.now!=null?<Lead home={home}/>:data?.waiting?'전일 비교는 오전 3시에 열려요':ready||failed?dailyIssue:'전일 비교 확인 중'}</span>
   <span className="ac-meta"><span>{dayLabel} 예정 · {label(scope)} · {priorLabel} 대비</span>{home?.result.now!=null?<span className="ac-move">{excluded?'배정 확인':'총'} {count(home.result.now)}편</span>:lastRead&&<span className="ac-move">{lastRead}</span>}</span>
   <span className="ac-explore">노선별 증감과 시간대별 여객 보기<GlanceIcon name="right" size={16}/></span>
  </button>
  <dialog className="kr-modal" ref={dialog} data-sheet={view==='choose'} aria-label="공항 마감 리포트" onKeyDown={e=>{
    if(e.key==='Escape'&&!e.defaultPrevented&&!e.nativeEvent.isComposing){
     e.preventDefault();e.stopPropagation();if(!e.repeat)back();
    }
   }} onCancel={e=>{e.preventDefault();back()}} onClick={e=>{if(e.target===dialog.current)close()}}>
   {view==='choose'?<div className="kr-choice">
    <div className="kr-head"><h2 tabIndex={-1} data-heading="subsection"><span className="heading-marker" aria-hidden="true"/>공항 마감 리포트</h2><SheetClose onClose={close}/></div>
    <button className="kr-option" onClick={()=>choose('day')}><i className="kr-note"/><span>전일 비교<small>{dayLabel} 예정 · {priorLabel} 마감 대비</small></span><GlanceIcon name="right" size={19}/></button>
    <button className="kr-option sand" onClick={()=>choose(first?last:current)}><i className="kr-bag"/><span>전월 마감<small>{first?monthLabel(today,last):shortDate(yesterday)+' MTD'} · 월 선택</small></span><GlanceIcon name="right" size={19}/></button>
    {dates&&<button className="kr-option kr-integration" onPointerDown={month.startIntegration} onClick={()=>choose('integration')}><i className="kr-pass"/><span>T2 대한항공·아시아나 통합 변화<small>{before} 대비 {after}</small></span><GlanceIcon name="right" size={19}/></button>}
   </div>:reading&&<div className="kr-page">
    <div className="kr-head"><button className="kr-back" onClick={back}><GlanceIcon name="right" size={17}/>{report?'요약':passengers?'전일 비교':'목록'}</button><h2 tabIndex={-1} data-heading="subsection"><span className="heading-marker" aria-hidden="true"/>{report?'보고 문구':passengers?'시간대별 여객':integration?'T2 통합 변화':daily?'전일 비교':'월별 마감'}</h2><SheetClose onClose={close}/></div>
    {integration&&initial?<T2Dates today={today} initial={initial} selected={custom} before={before} after={after} name={afterName} apply={value=>{select({today,value});setView('summary');setExpanded(false);setCopied('');setManual('')}}/>:<div className="kr-tabs" style={{'--i':scopes.indexOf(tab)} as CSSProperties}>{scopes.map(k=><button key={k} aria-pressed={k===tab} onClick={()=>setTab(k)}>{label(k)}</button>)}</div>}
    <div className="kr-scroll">
     {!daily&&!integration&&<div className="kr-period">
      <label><strong>{periodTitle}</strong>
       <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
       <select aria-label="마감 월 선택" value={period} onChange={e=>{setExpanded(false);setPeriod(e.target.value)}}>{periods.map(k=><option value={k} key={k}>{monthLabel(today,k)}</option>)}</select>
      </label><span>{reference}</span>
     </div>}
     {daily&&excluded&&!passengers&&<p className="kr-fine">터미널 배정 확인분 기준 · {excluded}</p>}
     <div key={tab+view+period} className="kr-reveal">
     {passengers?<PassengerView forecast={pax} scope={tab} base={base} setBase={setBase} failed={paxFailed} retry={retryHours}/>:loading?<div className="kr-loading" role="status" aria-label="마감 리포트 불러오는 중"><div/><div/></div>:!stats&&canReport?<>
      <section className="kr-card kr-partial">
       <div className="kr-line"><strong>{caption} · {label(scopeTab)}</strong><small>{reference}</small></div>
       {metrics.map(r=><div className="kr-metric" key={r.name}>
        <span>{r.name}</span><span>{units(r.now)}</span><span data-tone={r.delta===null?'flat':tint(r.delta)}>{r.label}{report&&r.rate!=='—'?' ('+r.rate+')':''}</span>
       </div>)}
       {metrics.length>1&&<p className="kr-fine">{scopeNote}</p>}
       <div className="kr-missing" role="status">{missing} <button onClick={daily?reload:month.retry}>다시 확인</button></div>
       {daily&&lastRead&&<small>{lastRead}</small>}
       {asOf&&<small>마지막 집계 {new Date(asOf).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</small>}
      </section>
      {daily&&!report?passengerEntry:<section className="kr-card">{hourBlock}</section>}
      {report&&manual===text&&<textarea readOnly aria-label="복사할 보고 문구" value={text} onFocus={e=>e.target.select()}/>}
     </>:!stats?<section className="kr-card" role="status">{daily&&data?.waiting?'오전 3시부터 전일 비교를 확인할 수 있어요.':daily?dailyIssue:month.error?'마감 자료를 불러오지 못했어요.':'마감 자료 확인 중'}
      {daily&&lastRead&&<p>{lastRead}</p>}
      {!daily&&!month.error&&<p>{custom?'선택 기간에':mtd||integration?'어제까지':'월말까지'} 빠진 날짜가 있으면 비교를 보류해요.</p>}
      {asOf&&<p>마지막 집계 {new Date(asOf).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</p>}
      {(daily?failed||ready:month.error||month.reply||month.review)&&<button onClick={daily?reload:month.retry}>다시 확인</button>}
      {(!daily||!data?.waiting)&&hourBlock}</section>
     :detail?<section className="kr-card kr-text"><div className="kr-line"><strong>{custom?'T2 기간 비교 · 일평균':integration?'T2 통합 전후 · 일평균':caption+' · '+label(tab)}</strong><i className={integration?'kr-pass':daily?'kr-note':'kr-bag'}/></div>
      <div className="kr-summary-line"><span>{daily?reference+' · ':''}출발 {units(stats.current)}</span><span>비교 기준 {units(stats.prior)}</span></div>
      <div className="kr-result" data-tone={tint(stats.delta)}>{detail.total.value} <span>{detail.total.rate}</span></div>
      {hourBlock}
      {detail.highlight&&<div className="kr-highlight">{detail.highlight}</div>}
      {detail.zones.map(({total,rows})=><div className="kr-zone" key={total.name}>
       {[total,...rows].map(r=><div key={r.name} className="kr-metric"><span>{r.name}</span><span data-tone={tint(r.n)}>{r.value}</span><span data-tone={tint(r.n)}>{r.rate}</span></div>)}
      </div>)}
      {daily&&tab==='T2'&&tracking(day)&&<p>{pax?.baseline??'통합 전 4주 같은 요일 평균 확인 중'}</p>}
      {manual===text&&<textarea readOnly aria-label="복사할 보고 문구" value={text} onFocus={e=>e.target.select()}/>}</section>
     :<>
      <section className={'kr-hero '+(integration?'kr-integration':daily?'':'sand')}><div><small>{daily?dayLabel+' 예정 · '+reference:(integration?'T2 일평균 출발 · ':'일평균 출발 · ')+windows?.[0]?.days+'일 기준'}</small>
       <div className="kr-flight-value">{daily&&'출발 '}<strong>{units(stats.current).slice(0,-1)}<span>편</span></strong> <Movement n={stats.delta} prior={stats.prior}/></div>
       {daily&&<small>{priorLabel} 마감 {units(stats.prior)}{currentFlights?.retrievedAt?' · '+kstNowIsoOf(currentFlights.retrievedAt).slice(11,16)+' 수집':''}</small>}
       {!daily&&<small>{custom?'기준 기간':integration?'통합 전':Number(previousFlightMonth(period).slice(5))+'월'} 일평균 {units(stats.prior)} · {windows?.[1]?.days}일 기준</small>}</div><i className={integration?'kr-pass':daily?'kr-note':'kr-bag'}/></section>
      {!daily&&<div className="kr-card kr-month-hours">{hourBlock}</div>}
      <section className="kr-card kr-month-routes"><div className="kr-line"><strong>목적지별 {daily?'':'일평균 '}증감</strong><small>{scopeTab==='all'?'T1 + T2 합산':scopeTab}</small></div>
       <table><thead><tr><th>출발 노선</th>{locations.map(z=><th key={z}>{z}</th>)}</tr></thead>
       <tbody>{[...stats.rows,{name:'전체 노선',values:stats.area,prior:stats.areaPrior}].map(r=><tr key={r.name}><th>{r.name}</th>{r.values.map((n,i)=><td key={i}><Movement n={n} prior={r.prior[i]}/></td>)}</tr>)}</tbody></table></section>
      {daily&&passengerEntry}
     </>}
     {stats&&integration&&<section className="kr-card kr-cohort"><strong>대한항공·아시아나 운항편</strong><small>{custom?'기준 기간':'통합 전'} 대비 일평균 증감</small>
      {cohort.split('\n').map((line,i)=><p key={i}>{line.replace(/([\p{Script=Hangul}·]+) (△ )?([+\d.]+편)/gu,(_,name,sign,n)=>name+'\u00a0'+(sign?'△\u00a0':'')+n)}</p>)}</section>}
     {stats&&!passengers&&<p className="kr-fine">{integration&&<>출발편과 여객은 T2 전체 기준이에요. 기간 차이가 통합 효과만을 뜻하지는 않아요.<br/></>}{scopeNote}{!daily&&!omitted&&' · 구역이나 목적지 미확인 편 제외'}</p>}
     </div>
    </div>
    {!passengers&&<button disabled={!canReport} className="kr-cta" onClick={()=>{if(report)void copy();else{trackAction('close_text');if(integration)trackAction('t2_text');setView('report')}}}>{report?copied===text?'복사했어요':expanded&&hours?.total.now!=null?'6개 구간 포함해 복사':'보고 문구 복사':'보고 문구 보기'}{!report&&<GlanceIcon name="right" size={18}/>}</button>}
   </div>}
  </dialog>
 </>
}
