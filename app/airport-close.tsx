'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  change,
  closeClock,
  closeHeadline,
  count,
  flightLines,
  forecastLines,
  longDate,
  scopes,
  shortDate,
  type Brief,
  type Forecast,
  type CloseScope,
  type Line,
} from '../lib/airport-close';
import { closePair,dayWindow,monthWindow,compare,closeText,reportDetail,display,locations,units } from '../lib/close-window';
import { previousFlightMonth,type AirportFlightMonth } from '../lib/airport-monthly-metrics';

import { InkStar } from './ink-star';
import { tracking } from '../lib/close-zones';
import { shiftKstDay } from '../lib/kst';

const label = (scope: CloseScope) => (scope === 'all' ? '전체' : scope);
const endpoint = '/api/live/airport-close';
async function load<T extends Brief | Forecast>(path: string, day: string, signal: AbortSignal) {
  const response = await fetch(path, { signal });
  if (!response.ok) throw Error('unavailable');
  const value: T = await response.json();
  if (value.day !== day || !Array.isArray(value.days) || value.days.length !== 3) throw Error('not-ready');
  return value;
}
function useBrief(today: string, open: boolean) {
  const [data, setData] = useState<Brief | null>(null);
  const [pax, setPax] = useState<Forecast | null>(null);
  const [failed, setFailed] = useState(false);
  const [paxFailed, setPaxFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [hoursVersion, setHoursVersion] = useState(0);
  const day = shiftKstDay(today, -1);
  const reload = () => setVersion((v) => v + 1);
  const retryHours = () => setHoursVersion((v) => v + 1);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number,
      expires = 0;
    function schedule(ms: number) {
      expires = Date.now() + ms;
      timer = window.setTimeout(() => {
        if (!document.hidden) reload();
      }, ms);
    }
    const wake = (e: Event) => {
      if (!document.hidden && expires && (Date.now() >= expires || e.type === 'online')) {
        expires = 0;
        reload();
      }
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pageshow', wake);
    window.addEventListener('online', wake);
    const clock = closeClock(new Date().toISOString());
    const remaining = clock.next - Date.now() + 100;
    queueMicrotask(() => {
      if (!signal.aborted) setFailed(false);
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
        setData(null);
        schedule(Math.min(900000, remaining));
      }, 12000);
      signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
      load<Brief>(endpoint, day, signal)
        .then((result) => {
          if (signal.aborted) return;
          if (Date.now() >= clock.next || result.days.some((d, i) => d.day !== clock.keys[i]))
            throw Error('stale');
          setData(result);
          const complete = flightLines(result, 'all').complete;
          schedule(Math.min(complete ? 3600000 : 300000, Math.max(100, clock.next - Date.now() + 100)));
        })
        .catch(() => {
          if (!signal.aborted) {
            setData(null);
            setFailed(true);
            schedule(Math.min(900000, remaining));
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
  const needsHours = !!(open && active?.days[0]?.flights);
  useEffect(() => {
    if (!needsHours) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setPax(null);
        setPaxFailed(false);
      }
    });
    const timeout = window.setTimeout(() => {
      controller.abort();
      setPaxFailed(true);
    }, 12000);
    controller.signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
    load<Forecast>(endpoint + '?view=hours', day, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPax(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPax(null);
          setPaxFailed(true);
        }
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [needsHours, day, hoursVersion, version]);
  return { data: active, pax: pax?.day === day && !paxFailed ? pax : null, failed, paxFailed, reload, retryHours };
}
function Delta({
  row,
  base,
  unit = '',
  percent = false,
}: {
  row: Line;
  base: 'prior' | 'week';
  unit?: string;
  percent?: boolean;
}) {
  const { tone, verb, signed, value, pct } = change(row.now, row[base]);
  return (
    <span
      className="ac-change"
      data-tone={tone}
      aria-label={
        value === null
          ? verb
          : count(Math.abs(value)) + unit + ' ' + verb + (percent && pct ? ' ' + pct.replace(/△ |\+/g, '') : '')
      }
    >
      {signed}
      {value !== null && unit}
      {percent && pct && value !== 0 && <small> ({pct})</small>}
    </span>
  );
}
function Grid({
  rows,
  heading,
  day,
  mode,
  unit = '편',
}: {
  rows: Line[];
  heading: string;
  day: string;
  mode: 'diff' | 'base' | 'rate';
  unit?: string;
}) {
  const diff = mode !== 'base';
  const print = (v: number | null) => (v === null ? <span data-tone="missing">집계 중</span> : count(v));
  return (
    <table className="ac-table" aria-label={heading + ' 단위 ' + unit}>
      <thead>
        <tr>
          <th>{heading}</th>
          <th>{shortDate(day)}</th>
          <th>전일{diff ? '비' : ''}</th>
          <th>전주{diff ? '비' : ''}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            <td>{print(row.now)}</td>
            {(['prior', 'week'] as const).map((base) => {
              const result = change(row.now, row[base]);
              return (
                <td key={base}>
                  {!diff ? (
                    print(row[base])
                  ) : mode === 'rate' ? (
                    result.pct ? (
                      <span
                        data-tone={result.tone}
                        aria-label={result.verb + ' ' + result.pct.replace(/△ |\+/g, '')}
                      >
                        {result.pct}
                      </span>
                    ) : (
                      <span data-tone="missing">{result.value === null ? '집계 중' : '—'}</span>
                    )
                  ) : (
                    <Delta row={row} base={base} unit={unit} />
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function Lead({ home }: { home: ReturnType<typeof flightLines> }) {
  const { title, details } = closeHeadline(home);
  if (home.result.now === null) return <>하루 출발편을 집계하고 있어요</>;
  if (!title) return <>출발편 {count(home.result.now)}편　전일 자료 확인 중</>;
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
function ForecastBlock({
  forecast,
  scope,
  mode,
  failed,
  retry,
}: {
  forecast: Forecast | null;
  scope: CloseScope;
  mode: 'diff' | 'base' | 'rate';
  failed: boolean;
  retry: () => void;
}) {
  const rows = forecast ? forecastLines(forecast, scope) : [];
  const missing = rows.some((x) => [x.now, x.prior, x.week].includes(null));
  return (
    <section>
      <h3 className="ac-topic">
        <span>출국 예상 여객 <small>환승 제외</small></span>
      </h3>
      {forecast ? (
        <>
          <Grid rows={rows} heading="시간대" day={forecast.day} mode={mode} unit="명" />
          {scope === 'all' && (
            <Grid
              rows={(['T1', 'T2'] as const).map((key) => ({ ...forecastLines(forecast, key)[0], label: key }))}
              heading="터미널"
              day={forecast.day}
              mode={mode}
              unit="명"
            />
          )}
        </>
      ) : (
        !failed && <p className="ac-tip">예상 여객을 불러오고 있어요</p>
      )}
      {(failed || missing) && (
        <div className="ac-tip">
          하루치가 확인되지 않은 여객 수는 제외했어요. <button onClick={retry}>다시 확인</button>
        </div>
      )}
    </section>
  );
}

type MonthReply={month:string;months:string[];data?:{months:AirportFlightMonth[]};calculatedAt?:string;lastPreparedAt?:string};
function useMonths(today:string,month:string|null){
 const [reply,set]=useState<MonthReply>();
 const [attempt,retry]=useState(0);
 const [failed,setFailed]=useState('');
 const key=today+'/'+month+'/'+attempt;
 useEffect(()=>{
  if(!month)return;
  const ac=new AbortController();
  const timer=setTimeout(()=>ac.abort('timeout'),12000);
  fetch('/api/live/airport-months?month='+month,{signal:ac.signal})
   .then(r=>{if(!r.ok)throw Error();return r.json() as Promise<MonthReply>})
   .then(r=>{if(!ac.signal.aborted&&r.month===month)set(r)})
   .catch(()=>{if(!ac.signal.aborted||ac.signal.reason==='timeout')setFailed(key)})
   .finally(()=>clearTimeout(timer));
  return ()=>{ac.abort();clearTimeout(timer)};
 },[month,key]);
 return {reply:reply?.month===month?reply:undefined,available:reply?.months??[],error:failed===key,retry:()=>retry(n=>n+1)};
}
const pretty=(ym:string)=>ym.slice(0,4)+'년 '+Number(ym.slice(5))+'월';
const tint=(n:number)=>n>0?'up':n<0?'down':'flat';
function Movement({n}:{n:number}){
 return <b data-tone={tint(n)} aria-label={n===0?'변동 없음':display(n)+' '+(n>0?'증가':'감소')}>{display(n)}</b>;
}
export function AirportClose({scope,today}:{scope:CloseScope;today:string}){
 const [view,setView]=useState<'closed'|'choose'|'summary'|'report'>('closed');
 const [period,setPeriod]=useState('day');
 const [tab,setTab]=useState(scope);
 const [mode,setMode]=useState<'diff'|'base'|'rate'>('diff');
 const [copied,setCopied]=useState('');
 const [manual,setManual]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 const open=view!=='closed',report=view==='report',daily=period==='day',reading=report||view==='summary';
 const day=shiftKstDay(today,-1),current=today.slice(0,7),last=previousFlightMonth(current);
 const {data,pax,failed,paxFailed,reload,retryHours}=useBrief(today,reading&&daily);
 const ready=data&&!data.waiting&&data.days.length===3?data:null;
 const home=ready?flightLines(ready,scope):null;
 const selection=ready&&reading&&daily?flightLines(ready,tab):null;
 const month=useMonths(today,reading&&!daily?period:null);
 const pair=closePair(today,period);
 const mtd=period===current;
 const periods=[...new Set([...(today.endsWith('-01')?[]:[current]),last,previousFlightMonth(last),...month.available.filter(k=>month.available.includes(previousFlightMonth(k))&&k<current)])].sort().reverse();
 const windows=!reading?undefined:daily?ready?.days.slice(0,2).map(d=>dayWindow(d,tab)):pair?.map(end=>monthWindow(month.reply?.data?.months.find(m=>m.month===end.slice(0,7)),end,tab));
 const stats=windows?.[0]&&windows[1]?compare(windows[0],windows[1]):null;
 const asOf=month.reply?.calculatedAt??month.reply?.lastPreparedAt;
 const reference=daily?shortDate(shiftKstDay(day,-1))+' 대비':pretty(previousFlightMonth(period))+' 마감 대비';
 const caption=daily?longDate(day):(mtd?shortDate(day)+' MTD':Number(period.slice(5))+'월 마감')+' · 일평균';
 const detail=stats&&report?reportDetail(stats):null;
 const lines=stats&&detail?closeText(stats,(daily?caption:period.slice(0,4)+'년 '+caption)+' · '+label(tab)+' · '+reference,!daily,detail):[];
 if(daily&&tracking(day)&&tab==='T2'&&pax?.baseline)lines.push(pax.baseline);
 if(!daily&&stats)lines.push('구역·목적지 미확인 편은 노선 비교에서 제외.');
 const text=lines.filter(Boolean).join('\n\n');
 const close=()=>setView('closed');
 const back=()=>setView(report?'summary':reading?'choose':'closed');
 function choose(p:string){setPeriod(p);setView('summary');setCopied('');setManual('')}
 useEffect(()=>{
  const el=dialog.current;if(!open||!el)return;
  const saved=document.body.style.overflow;
  document.body.style.overflow='hidden';el.showModal();
  return ()=>{el.close();document.body.style.overflow=saved};
 },[open]);
 useEffect(()=>{dialog.current?.querySelector('.kr-scroll')?.scrollTo(0,0)},[period,tab,view]);
 async function copy(){
  try{await navigator.clipboard.writeText(text);setCopied(text)}catch{setManual(text)}
 }
 return <>
  <button type="button" className="ac-notice" aria-haspopup="dialog" onClick={()=>{setTab(scope);setView('choose')}}>
   <span className="ac-first"><span className="inktitle"><InkStar/>공항 마감 리포트</span><span className="ac-action">전일·전월 보기 〉</span></span>
   <span className="ac-summary" key={scope}>{home?<Lead home={home}/>:data?.waiting?'전일 마감은 오전 3시에 열려요':'전일 마감 확인 중'}</span>
   <span className="ac-meta"><span>{longDate(day)} · {label(scope)}</span>{home?.result.now!=null&&<span>총 {count(home.result.now)}편</span>}</span>
  </button>
  <dialog className="kr-modal" ref={dialog} data-sheet={view==='choose'} aria-label="공항 마감 리포트" onCancel={e=>{e.preventDefault();back()}} onClick={e=>{if(e.target===dialog.current)close()}}>
   {view==='choose'?<div className="kr-choice">
    <div className="kr-head"><h2 data-heading="subsection"><span className="heading-marker" aria-hidden="true"/>공항 마감 리포트</h2><button onClick={close} aria-label="닫기">×</button></div>
    <button className="kr-option" onClick={()=>choose('day')}><i className="kr-note"/><span>전일 마감<small>{longDate(day)}</small></span>〉</button>
    <button className="kr-option sand" onClick={()=>choose(last)}><i className="kr-bag"/><span>전월 마감<small>{pretty(last)} 마감 · 월 선택</small></span>〉</button>
    {!today.endsWith('-01')&&<button className="kr-mtd" onClick={()=>choose(current)}>이번 달 MTD <span>{shortDate(day)}까지 · 전월 일평균 비교 〉</span></button>}
   </div>:reading&&<div className="kr-page">
    <div className="kr-head"><button onClick={back}>〈 {report?'요약':'목록'}</button><h2 data-heading="subsection"><span className="heading-marker" aria-hidden="true"/>{report?'보고 문구':daily?'전일 마감':mtd?'이번 달 MTD':'월별 마감'}</h2><button onClick={close} aria-label="닫기">×</button></div>
    <div className="kr-tabs" style={{'--i':scopes.indexOf(tab)} as CSSProperties}>{scopes.map(k=><button key={k} aria-pressed={k===tab} onClick={()=>setTab(k)}>{label(k)}</button>)}</div>
    <div className="kr-scroll">
     {!daily&&<div className="kr-period"><select aria-label="마감 월 선택" value={period} onChange={e=>setPeriod(e.target.value)}>{periods.map(k=><option value={k} key={k}>{k===current?shortDate(day)+' MTD':pretty(k)+' 마감'}</option>)}</select><span>{reference}</span></div>}
     <div key={tab+view+period} className="kr-reveal">
     {!stats?<section className="kr-card" role="status">{daily&&data?.waiting?'오전 3시부터 전일 마감을 확인할 수 있어요.':'마감 자료 확인 중'}
      <p>{daily?'전일과 비교일의 집계가 완료되면 표시해요.':(mtd?'어제까지':'월말까지')+' 빠진 날짜가 있으면 비교를 보류해요.'}</p>
      {asOf&&<p>마지막 집계 {new Date(asOf).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</p>}
      {(daily?failed||ready:month.error||month.reply)&&<button onClick={daily?reload:month.retry}>다시 확인</button>}</section>
     :detail?<section className="kr-card kr-text"><div className="kr-line"><strong>{caption} · {label(tab)}</strong><i className={daily?'kr-note':'kr-bag'}/></div>
      <div className="kr-summary-line"><span>{daily?reference+' · ':''}출발 {units(stats.current)}</span><span>비교 기준 {units(stats.prior)}</span></div>
      <div className="kr-result" data-tone={tint(stats.delta)}>{detail.total.value} <span>{detail.total.rate}</span></div>
      {detail.highlight&&<div className="kr-highlight">{detail.highlight}</div>}
      {detail.zones.map(({total,rows})=><div className="kr-zone" key={total.name}>
       {[total,...rows].map(r=><div key={r.name} className="kr-metric"><span>{r.name}</span><span data-tone={tint(r.n)}>{r.value}</span><span data-tone={tint(r.n)}>{r.rate}</span></div>)}
      </div>)}
      {daily&&tab==='T2'&&tracking(day)&&<p>{pax?.baseline??'통합 전 4주 같은 요일 평균 확인 중'}</p>}
      {manual===text&&<textarea readOnly aria-label="복사할 보고 문구" value={text} onFocus={e=>e.target.select()}/>}</section>
     :<>
      <section className={'kr-hero '+(daily?'':'sand')}><div><small>{daily?longDate(day)+' · '+reference:mtd?shortDate(day)+' MTD · 일평균':windows?.[0]?.days+'일 마감 일평균'}</small>
       <div>출발 <strong>{units(stats.current)}</strong> <Movement n={stats.delta}/></div>
       {!daily&&<small>{Number(previousFlightMonth(period).slice(5))}월 일평균 {units(stats.prior)} · {windows?.[1]?.days}일 기준</small>}</div><i className={daily?'kr-note':'kr-bag'}/></section>
      <section className="kr-card"><div className="kr-line"><strong>목적지별 {daily?'':'일평균 '}증감</strong><small>{tab==='all'?'T1 + T2 합산':tab}</small></div>
       <table><thead><tr><th>출발 노선</th>{locations.map(z=><th key={z}>{z}</th>)}</tr></thead>
       <tbody>{[...stats.rows,{name:'전체 노선',values:stats.area}].map(r=><tr key={r.name}><th>{r.name}</th>{r.values.map((n,i)=><td key={i}><Movement n={n}/></td>)}</tr>)}</tbody></table></section>
      {daily&&selection&&ready&&<details className="kr-more"><summary>시간대·여객 상세 보기</summary>
      <div className="ac-switch" role="group" aria-label="비교표 표시 방식">
                          {(['diff', 'rate', 'base'] as const).map((m, i) => (
                            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
                              {['증감 수', '증감률', '날짜별 수치'][i]}
                            </button>
                          ))}
                        </div>
                        {mode === 'rate' && (
                          <p className="ac-tip">비교 기준이 5편 미만이면 증감률을 표시하지 않습니다.</p>
                        )}
                        {tab === 'all' && (
                          <section>
                            <h3>터미널별 출발편</h3>
                            <Grid rows={selection.totals} heading="터미널" day={day} mode={mode} />
                          </section>
                        )}
                        <section>
                          <h3 className="ac-topic">
                            <span>주요 목적지 <small>출발편</small></span>
                          </h3>
                          {selection.routes.length ? (
                            <Grid rows={selection.routes} heading="국가" day={day} mode={mode} />
                          ) : (
                            <p className="ac-tip">목적지 분류를 확인하고 있어요</p>
                          )}
                        </section>
                        <section>
                          <h3 className="ac-topic">
                            <span>탑승구 배정 <small>출발편</small></span>
                          </h3>
                          {selection.areas.map(({ key, rows }) => (
                            <div className="ac-zones" key={key}>
                            <Grid
                              rows={rows}
                              heading={key === 'T1' ? 'T1 본관' : 'T2'}
                              day={day}
                              mode={mode}
                            />

                            </div>
                          ))}
                          <p className="ac-tip">중앙은 양쪽에 포함돼 두 수치를 합산하지 않습니다.</p>
                        </section>
                        {selection.result.now !== null && (
                          <ForecastBlock
                            forecast={pax}
                            scope={tab}
                            mode={mode}
                            failed={paxFailed}
                            retry={retryHours}
                          />
                        )}

      </details>}
     </>}
     {stats&&<p className="kr-fine">중앙은 양쪽에 포함돼요. T1 구역은 본관 기준이에요.{!daily&&' 구역·목적지 미확인 편은 노선 비교에서 제외해요.'}</p>}
     </div>
    </div>
    <button disabled={!stats} className="kr-cta" onClick={()=>report?void copy():setView('report')}>{report?copied===text?'복사했어요':'보고 문구 복사':'보고 문구 보기 〉'}</button>
   </div>}
  </dialog>
 </>
}
