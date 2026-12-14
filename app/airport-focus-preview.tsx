'use client';
import {chineseText} from '../lib/chinese-ui';
import {HomeCheckpointWaits} from './home-checkpoint-waits';
import {MonthlyAirportScope} from './monthly-airport-scope';
import {sortCalendarEvents} from '../lib/calendar-display-order';
/** Approval-only composition. No production menu, collector or API behavior changes. */
import {useState,useEffect,useRef,createContext,useContext} from 'react';
import {useBottomNavigationViewport} from './use-bottom-navigation-viewport';
import {useGlassNavigation} from './use-glass-navigation';
import './preparation-calendar.css';
import {PreparationArrivalLink} from './preparation-arrival-link';
import {NavigationIcon} from './navigation-icon';
import './glass-navigation.css';
import {useSearchParams} from 'next/navigation';
import dynamic from 'next/dynamic';
import AirportGlancePreview,{type GlanceOverviewContext} from './airport-glance-preview';
import {AirportSceneArtwork} from './airport-scene-model';
import {AirportRouteCountryPassengers,RoutePassengerPlacement} from './airport-route-country-passengers';
import {useAirportPassengerStats} from './airport-passenger-stats-client';
import {GlanceWeekComparison} from './glance-week-comparison';
import {ComparisonBasisText} from './comparison-basis-text';
import {DailyAverageComparison} from './daily-average-comparison';
import {ChangeRate,CountChange} from './change-rate';
import {CountryFlag} from './airport-country-flag';
import {briefText,briefCountryName} from '../lib/brief-localization';
import {PassengerBriefComparison} from './airport-brief-comparison';
import {PreparationEvent} from './airport-preparation-event';
import type {EventFlightContext} from '../lib/event-country-flights';
import type {Lang,Terminal} from './retailpulse-data';
import type {AirportSection} from './airport-view';
import type {IndustryId} from '../lib/industry-guidance';
import holidays from '../data/airport-focus-preview/holidays-summary.json';
import {AirportFocusData,useAirportFocusData,type FocusTrend} from './airport-focus-data';
import {flightHolidayContext,planningHolidays,mergeBriefHolidays} from '../lib/holiday-flight-brief';
import {describeHolidayPeriod} from '../lib/holiday-period-comparison.mjs';
import './airport-focus-preview.css';
import './airport-mobile-country-copy.css';
import './airport-focus-cards.css';
const ArrivalAllowancesPreview=dynamic(()=>import('./arrival-allowances-preview'));
const AirportView=dynamic(()=>import('./airport-view').then(module=>module.AirportView));
const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1});
const people=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:0});

type Tab='home'|'status'|'countries'|'prepare'|'more';
const tabs:Array<[Tab,string]>=[['home','한눈에'],['status','공항 현황'],['countries','국가별 흐름'],['prepare','미리 준비'],['more','더보기']];

function useBriefHolidays(){
 const {calendarEvents,calendarReplacementScopes}=useAirportFocusData();
 return mergeBriefHolidays(holidays.events,calendarEvents,calendarReplacementScopes);
}
const FocusLanguage=createContext<Lang>('ko');
function CalendarPlaceholder({lang:provided}:{lang?:Lang}){const inherited=useContext(FocusLanguage),lang=provided??inherited;return <section id="focus-holidays" className="focus-calendar" aria-busy="true"><div className="focus-section-heading"><div><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"다가오는 국가별 휴일")}</h2><p>{chineseText(lang,"공식 일정 자료를 준비하고 있습니다.")}</p></div></div></section>;}
const DetailedHolidayList=dynamic(()=>import('./airport-focus-holidays'),{ssr:false,loading:()=> <CalendarPlaceholder/>});
export function HolidayList(props:{full?:boolean;onMore?:()=>void;lang?:Lang}){
 const [ready,setReady]=useState(Boolean(props.full)),host=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(props.full||ready||!host.current)return;
  if(!('IntersectionObserver' in window)){const frame=requestAnimationFrame(()=>setReady(true));return()=>cancelAnimationFrame(frame);}
  const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setReady(true);observer.disconnect();}},{rootMargin:'240px'});
  observer.observe(host.current);return()=>observer.disconnect();
 },[props.full,ready]);
 return <div ref={host} className="focus-calendar-deferred">{props.full||ready?<FocusLanguage.Provider value={props.lang??'ko'}><DetailedHolidayList {...props}/></FocusLanguage.Provider>:<CalendarPlaceholder lang={props.lang}/>}</div>;
}
export function StaffCalendarContext({onMore,lang='ko'}:{onMore:()=>void;lang?:Lang}){
 const events=useBriefHolidays();
 const {asOf}=useAirportFocusData();if(!asOf)return null;
 const day=new Date(`${asOf}T00:00:00Z`),weekday=(day.getUTCDay()+6)%7;
 const start=new Date(day.getTime()-weekday*86400000).toISOString().slice(0,10),end=new Date(day.getTime()+(6-weekday)*86400000).toISOString().slice(0,10);
 const currentEvents=planningHolidays(events,start,end,asOf,new Map());
 if(!currentEvents.length)return null;
 return <section className="focus-staff-calendar"><h3 data-heading="subsection"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"이번 주 공식 일정")}</h3><small>{chineseText(lang,start)} ~ {chineseText(lang,end)}{chineseText(lang," · 국가별 공식 일정")}</small>{sortCalendarEvents(currentEvents).map(event=><p key={event.id}><b>{chineseText(lang,event.countryLabel)}: {chineseText(lang,event.name)}</b> {chineseText(lang,event.start)} ~ {chineseText(lang,event.end)}<br/><small>{chineseText(lang,event.scope)} · {chineseText(lang,describeHolidayPeriod(event,asOf).text)}{chineseText(lang," · 확인 ")}{chineseText(lang,event.verifiedAt)}</small></p>)}<button onClick={onMore}>{chineseText(lang,"국가별 일정과 적용 대상 보기 ↗")}</button><small>{chineseText(lang,"일정만으로 고객 국적·매출·출국 집중 시점을 판단하지 않습니다.")}</small></section>;
}
function TrendsPlaceholder({lang:provided}:{lang?:Lang}){const inherited=useContext(FocusLanguage),lang=provided??inherited;return <section className="focus-trends" id="focus-country-trends" aria-busy="true"><div className="focus-section-heading focus-trend-heading"><div><h2 data-heading="section" className="focus-trend-question"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"한 달의 변화일까, 이어지는 흐름일까")}</h2><p>{chineseText(lang,"월별 공식 여객 자료를 준비하고 있습니다.")}</p></div></div></section>;}
const DetailedCountryTrends=dynamic(()=>import('./airport-focus-trends'),{ssr:false,loading:()=> <TrendsPlaceholder/>});
export function CountryTrends(props:{full?:boolean;onMore?:()=>void;lang?:Lang}){
 const [ready,setReady]=useState(Boolean(props.full)),host=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(props.full||ready||!host.current)return;
  if(!('IntersectionObserver' in window)){const frame=requestAnimationFrame(()=>setReady(true));return()=>cancelAnimationFrame(frame);}
  const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setReady(true);observer.disconnect();}},{rootMargin:'240px'});
  observer.observe(host.current);return()=>observer.disconnect();
 },[props.full,ready]);
 return <div ref={host}>{props.full||ready?<FocusLanguage.Provider value={props.lang??'ko'}><DetailedCountryTrends {...props}/></FocusLanguage.Provider>:<TrendsPlaceholder lang={props.lang}/>}</div>;
}
export function CountryBriefing({month,lang='ko'}:{month:string;lang?:Lang}){
 const {reply}=useAirportPassengerStats(month);
 const current=reply?.current.ROUTE_COUNTRY_PASSENGERS,previous=reply?.previous.ROUTE_COUNTRY_PASSENGERS;
 const prior=new Map((previous?.rows??[]).filter(row=>!row.aggregate).map(row=>[row.label,row.departures]));
 const rows=(current?.rows??[]).filter(row=>!row.aggregate&&row.departures!==null&&prior.get(row.label)!==null&&prior.get(row.label)!==undefined).sort((a,b)=>b.departures!-a.departures!).slice(0,3);
 return <section className="focus-country-brief" aria-label={chineseText(lang,"국가별 핵심 브리핑")}><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"최근 공개 월, 먼저 볼 변화")}</h2>{chineseText(lang,reply?.month&&/^\d{4}-(0[1-9]|1[0-2])$/.test(reply.month)&&<p className="focus-country-reference-month"><strong>{lang==='en'?new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(reply.month+'-01T00:00:00Z')):<>{chineseText(lang,reply.month.slice(0,4))}{chineseText(lang,"년 ")}{Number(reply.month.slice(5))}{chineseText(lang,"월 기준")}</>}</strong></p>)}<small>{chineseText(lang,reply?.previousMonth??'전월 확인 중')} → {chineseText(lang,reply?.month??'최근 월 확인 중')}{chineseText(lang," · 노선 국가별 공식 출발 여객")}</small>{rows.length?<ul>{rows.map(row=>{const before=prior.get(row.label)!,difference=row.departures!-before,rate=before>0?difference/before*100:null;return lang==='en'?<li key={row.label}><b>{chineseText(lang,row.label)}: {people.format(row.departures!)} passengers</b>. {difference===0?'Unchanged from the previous month.':<>{difference>0?'Up':'Down'} <b>{people.format(Math.abs(difference))}</b>{rate!==null?<> (<ChangeRate value={rate} lang={lang}/>)</>:null} from the previous month.</>}</li>:lang==='zh'?<li key={row.label}><b>{chineseText(lang,row.label)} {people.format(row.departures!)}人</b>。较上月{difference===0?'旅客人数相同。':<>{difference>0?'增加':'减少'}<b>{people.format(Math.abs(difference))}人</b>{rate!==null?<>（<ChangeRate value={rate} lang={lang}/>）</>:null}。</>}</li>:<li key={row.label}><b>{chineseText(lang,row.label)} {chineseText(lang,people.format(row.departures!))}{chineseText(lang,"명")}</b>{chineseText(lang,". 전월보다 ")}{chineseText(lang,difference===0?'여객 수가 같습니다.':<><b>{chineseText(lang,people.format(Math.abs(difference)))}{chineseText(lang,"명")}</b>{rate!==null?<>(<ChangeRate value={rate} lang={lang}/>)</>:null} {chineseText(lang,difference>0?'늘었습니다':'줄었습니다')}.</>)}</li>;})}</ul>:<p>{chineseText(lang,"같은 기준의 월별 비교 자료를 확인하고 있습니다.")}</p>}</section>;
}
function PreparationBrief({flights,lang='ko'}:{flights?:EventFlightContext;lang?:Lang}){
 const t=(ko:string,en:string,zh:string)=>briefText(lang,ko,en,zh);
 const events=useBriefHolidays();
 const {asOf}=useAirportFocusData();
 const {reply}=useAirportPassengerStats(asOf?asOf.slice(0,7):null);
 if(!asOf)return <section className="focus-preparation-brief" aria-label={chineseText(lang,t("다음 주 준비","Next-week planning","下周准备"))} aria-busy="true">{[t("다음 주","Next week","下周")].map((label,index)=><div key={label}><h3 data-heading="subsection" className="focus-brief-band"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,label)} <small>{chineseText(lang,t('기준일 확인 중','Checking reference date','正在确认基准日期'))}</small></h3><p><span className="focus-event-row">{chineseText(lang,t('공식 일정 확인 중','Checking official dates','正在确认官方日期'))}</span><span className="focus-event-row" aria-hidden="true">&nbsp;</span></p><small>{chineseText(lang,index===0?t("행사·입고 일정과 겹치는 날짜를 대조하세요.","Compare these dates with your events and deliveries.","请对照活动及到货日期。"):t("비교할 월별 실적을 확인하고 있습니다.","Checking comparable monthly results.","正在确认可比较的月度实绩。"))}</small></div>)}</section>;
 const anchor=new Date(`${asOf}T00:00:00Z`),weekday=(anchor.getUTCDay()+6)%7;
 const weekStart=new Date(anchor);weekStart.setUTCDate(anchor.getUTCDate()+7-weekday);
 const weekEnd=new Date(weekStart);weekEnd.setUTCDate(weekStart.getUTCDate()+6);
 const iso=(date:Date)=>date.toISOString().slice(0,10),short=(date:Date)=>`${date.getUTCMonth()+1}/${date.getUTCDate()}`;
 const counts=new Map((reply?.current.ROUTE_COUNTRY_PASSENGERS?.rows??[]).filter(row=>!row.aggregate&&row.departures!==null).map(row=>[row.label,row.departures!]));
 const pick=(start:Date,end:Date)=>planningHolidays(events,iso(start),iso(end),asOf,counts);
 const weeks=pick(weekStart,weekEnd);
 const describe=(events:typeof weeks)=>events.length?sortCalendarEvents(events).map(event=><PreparationEvent lang={lang} key={event.id} event={event} flights={flights} planning/>):<><span className="focus-event-row">{chineseText(lang,t("확인된 대표 일정을 대조하고 있습니다.","Checking verified representative dates.","正在核对已确认的代表性日程。"))}</span><span className="focus-event-row" aria-hidden="true">&nbsp;</span></>;
 return <section className="focus-preparation-brief" aria-label={chineseText(lang,t("다음 주 준비","Next-week planning","下周准备"))}><div><h3 data-heading="subsection" className="focus-brief-band"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,t("다음 주","Next week","下周"))} <small>{chineseText(lang,short(weekStart))} ~ {chineseText(lang,short(weekEnd))}</small></h3><div className="focus-preparation-events">{describe(weeks)}</div></div></section>;
}
function SelectedCountryChanges({context,lang='ko'}:{context:GlanceOverviewContext;lang?:Lang}){
 const t=(ko:string,en:string,zh:string)=>briefText(lang,ko,en,zh);
 const events=useBriefHolidays();
 const {asOf}=useAirportFocusData();
 const title=context.day&&asOf&&context.day!==asOf?t("선택일 주목할 변화","Changes on the selected day","所选日期的主要变化"):t("오늘 주목할 변화","Today’s notable changes","今日主要变化");
 const rows=context.selectedCountryChanges??[];
 if(!rows.length)return <div className="focus-selected-country-changes" aria-busy={context.flights===null}><h3 data-heading="subsection" className="focus-brief-band"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,title)}</h3><p className="focus-country-change-empty">{chineseText(lang,context.flights===null?t("노선별 비교 자료 확인 중","Checking route comparisons","正在确认航线对比资料"):t("표시할 비교 항목이 없습니다.","No comparable items available.","暂无可显示的对比项目。"))}</p><p aria-hidden="true">&nbsp;</p><small>{chineseText(lang,context.day||t("기준일 확인 중","Checking reference date","正在确认基准日期"))} · {chineseText(lang,t('선택한 공항 범위 기준','Selected airport area','所选机场范围'))}</small></div>;
 if(context.placement==='planning'&&lang==='ko')return <section className="focus-selected-country-changes" id="today-changes">
   <h3 data-heading="subsection" className="focus-brief-band"><span className="heading-marker" aria-hidden="true"/>{title}</h3>
   <div className="kt-route-changes">{rows.map(row=>{
     const related=flightHolidayContext(events,row,context.day,asOf);
     return <div className="kt-route-change" key={row.country} data-country={row.country}>
       <div><CountryFlag code={row.country} size={24}/><strong>{row.label}행</strong><b>{row.count.toLocaleString('ko')}편</b></div>
       <div><span>전월 일평균 대비</span><strong>
         <CountChange delta={row.delta} format={number.format} lang={lang} unit="편"/> <span>(<ChangeRate value={row.percent} lang={lang}/>)</span>
       </strong></div>
       {related&&<PreparationEvent lang={lang} event={related.event} flights={context.eventFlights}/>}
     </div>;
   })}</div>
   <small>{context.day} · {context.scope==='all'?'공항 전체':context.scope} · {rows[0].month} 수집일 {rows[0].days}일 기준</small>
 </section>;
 return <div className="focus-selected-country-changes"><h3 data-heading="subsection" className="focus-brief-band"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,title)}</h3>{rows.map(row=>{const related=flightHolidayContext(events,row,context.day,asOf);return related?<PreparationEvent lang={lang} key={row.country} event={related.event} flights={context.eventFlights}/>:<p className="focus-country-change-copy" key={row.country}>{chineseText(lang,t(`${row.label}행 `,`To ${briefCountryName(row.country,row.label,lang)}: `,`飞往${briefCountryName(row.country,row.label,lang)} `))}<b>{row.count}{chineseText(lang,t('편',' flights','班'))}</b>, {lang==='ko'&&<span className="focus-country-change-short">{`기준 일평균보다 약 ${Math.round(Math.abs(row.delta))}편 ${row.delta>0?'많음':'적음'}`}</span>}<span className={lang==='ko'?'focus-country-change-full':undefined}>{chineseText(lang,t(`${row.basis??row.month+' 수집분 일평균'}보다 약 ${Math.round(Math.abs(row.delta))}편 ${row.delta>0?'많음':'적음'}`,`about ${Math.round(Math.abs(row.delta))} ${row.delta>0?'more':'fewer'} flights than the ${row.basis??row.month+' collected-day average'}`,`比${row.basis??row.month+'已采集日均'}约${row.delta>0?'多':'少'}${Math.round(Math.abs(row.delta))}班`))}</span> (<ChangeRate value={row.percent} lang={lang==='ja'?'ko':lang}/>)</p>;})}<small>{chineseText(lang,context.day)} · {chineseText(lang,context.scope==='all'?t("공항 전체","All airport areas","全机场"):context.scope)} · {chineseText(lang,t(`${rows[0].month} 포함 ${rows[0].days}일 일평균 대비`,`Compared with the ${rows[0].days}-day daily average including ${rows[0].month}`,`与包含${rows[0].month}的${rows[0].days}天日均比较`))}</small></div>;
}
function TodayReturnContext({context,lang='ko'}:{context:GlanceOverviewContext;lang?:Lang}){
 const t=(ko:string,en:string,zh:string)=>briefText(lang,ko,en,zh);
 const events=useBriefHolidays();
 const {asOf}=useAirportFocusData();
 if(!asOf||!context.day)return null;
 const counts=new Map((context.selectedCountryChanges??[]).map(row=>[row.label,row.count]));
 const ending=planningHolidays(events,context.day,context.day,asOf,counts);
 if(!ending.length)return null;
 return <div className="focus-selected-country-changes focus-return-context" aria-label={chineseText(lang,t("오늘 귀국 준비","Today’s return planning","今日返程准备"))}><h3 data-heading="subsection" className="focus-brief-band"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,context.day===asOf?t("오늘 귀국 준비","Today’s return planning","今日返程准备"):t("선택일 귀국 준비","Return planning for the selected day","所选日期返程准备"))}</h3><div className="focus-return-events">{sortCalendarEvents(ending).map(event=><PreparationEvent lang={lang} key={event.id} event={event} flights={context.eventFlights}/>)}</div></div>;
}
function InterruptedFlightReferences({context, lang}:{context:GlanceOverviewContext;lang:Lang}) {
 const recovery=context.interruptedFlights;
 if(!recovery)return null;
 const mean=recovery.referenceMean;
 const unit={ko:'편',en:' flights',zh:'班',ja:'便'}[lang];
 const daily={ko:'수집분 일평균',en:'Collected-day mean',zh:'采集日均',ja:'収集日の日平均'}[lang];
 return <>
  <GlanceWeekComparison total={null} day={context.day} scope={context.scope} reference={context.weekReference} kind="flights" lang={lang} referenceOnly/>
  {mean!==null&&<div className="focus-flight-comparison"><span className="daily-comparison-change">② {new Intl.NumberFormat(lang,{maximumFractionDigits:1}).format(mean)}{unit}</span><small className="daily-comparison-basis">{recovery.referenceBasis} · {daily}</small></div>}
 </>;
}

export function OverviewHeadline({context,lang='ko'}:{context:GlanceOverviewContext;onCountries:()=>void;onPrepare:()=>void;lang?:Lang}){
 const t=(ko:string,en:string,zh:string)=>briefText(lang,ko,en,zh);
 if(context.placement==='planning')return <div className="kt-home-stories"><div className="focus-selected-country-stack"><SelectedCountryChanges lang={lang} context={context}/><TodayReturnContext lang={lang} context={context}/></div><PreparationBrief lang={lang} flights={context.eventFlights}/></div>;
 const inHero=context.placement==='hero';
 return <section className="focus-report" data-brief-cards={lang==='ko'?'approved':undefined} aria-label={chineseText(lang,t("선택일 핵심 변화","Key changes for the selected day","所选日期的主要变化"))}>{!inHero&&<><div className="focus-report-title">{lang==='ko'&&<span className="focus-brief-emblem" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 6a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM9 2h6m-3 0v4m5.5 2.5 2-2"/><path d="M12 9v5l3 2"/></svg></span>}<h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,t("출근 후 30초 확인","30-second work briefing","上班后30秒速览"))}</h2></div><p className="focus-report-date">{chineseText(lang,t(`${context.day||'자료 확인 중'} 기준`,`As of ${context.day||'checking data'}`,`基准 ${context.day||'正在确认资料'}`))}{lang==='ko'&&<> · {context.scope==='all'?'공항 전체':context.scope==='CONCOURSE'?'탑승동':context.scope==='T1'?'T1 본관':'T2'}</>}</p></>}<div className="focus-report-lines"><h3 data-heading="subsection" className="focus-figures-title"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,lang==='ja'?'出国者数（乗継客含む）':t("출국객 수 (환승객 포함)","Departing passengers (incl. transfers)","出境旅客人数（含中转）"))}</h3><div className="focus-number-first-grid"><div className="focus-core-metric focus-people-metric" data-metric-state={context.referenceSum===null?'pending':'available'}><p className="focus-metric-label">{chineseText(lang,lang==='ja'?'予想人数 · 単純合計':t('예상 인원 · 단순합계','Forecast people · arithmetic sum','预计人数 · 简单合计'))}</p><p><b className="focus-passenger-total focus-metric-total"> {chineseText(lang,context.referenceSum===null?t('확인 중','Checking','确认中'):`${people.format(context.referenceSum)}${t('명',' people','人')}`)}</b></p>{lang==='ko'&&<p className="focus-brief-parts focus-passenger-parts"><><span className="focus-passenger-part">{chineseText(lang,t('출국','Departures','出境'))} {chineseText(lang,context.passengers===null?t('확인 중','Checking','确认中'):`${people.format(context.passengers)}${t('명',' people','人')}`)}</span>{' + '}<span className="focus-passenger-part">{chineseText(lang,t('환승','Transfers','中转'))} {chineseText(lang,context.transferPassengers===null?t('확인 중','Checking','确认中'):`${people.format(context.transferPassengers)}${t('명',' people','人')}`)}</span></></p>}{!inHero&&lang==='ko'&&context.tomorrowTransferStatus&&<p className="focus-brief-parts" data-testid="tomorrow-transfer-status" role="status">{context.tomorrowTransferStatus==='scheduled'?'내일 환승객 예고는 오늘 17시 공식 갱신 예정':<>내일 환승객 자료 아직 수집되지 않음 · <a href="https://www.airport.kr/ap_ko/883/subview.do">공항 원문 보기</a></>}</p>}<GlanceWeekComparison basisOnly={inHero} total={context.referenceSum} day={context.day} scope={context.scope} reference={context.weekReference} pending={context.weekPending} kind="people" lang={lang}/><PassengerBriefComparison lang={lang} basisOnly={inHero} showCalculation={lang!=='ko'} marker="②" showCountSymbol={lang!=='ko'} pending={context.comparisonPending} total={context.referenceSum} day={context.day} baseline={context.passengerBaseline} parts={lang==='ko'?undefined:<><span className="focus-passenger-part">{chineseText(lang,lang==='ja'?'出国':t('출국','Departures','出境'))} {chineseText(lang,context.passengers===null?t('확인 중','Checking','确认中'):`${people.format(context.passengers)}${t('명',' people','人')}`)}</span>{' + '}<span className="focus-passenger-part">{chineseText(lang,lang==='ja'?'乗継':t('환승','Transfers','中转'))} {chineseText(lang,context.transferPassengers===null?t('확인 중','Checking','确认中'):`${people.format(context.transferPassengers)}${t('명',' people','人')}`)}</span></>}/></div><div className="focus-core-metric focus-flight-metric" data-metric-state={context.flights===null?'pending':'available'}><p className="focus-metric-label">{context.interruptedFlights?.retrievedAt?({ko:'공식 사전 출발 일정',en:'Official advance departure schedule',zh:'官方预先出发航班',ja:'公式の事前出発予定'})[lang]:chineseText(lang,t('출발 예정편','Scheduled departures','计划出发航班'))}</p><p><b className="focus-metric-total" title={context.exactFlightScan?({ko:'최근 전체 수집 기준 · 잠정 출발 예정편',en:'Latest complete collection · provisional scheduled departures',zh:'最近一次完整采集 · 暂定出发航班',ja:'直近の全件収集 · 暫定出発予定便'})[lang]:undefined}>{chineseText(lang,context.flights===null?t('확인 중','Checking','确认中'):`${number.format(context.flights)}${t('편',' flights','班')}`)}</b></p>{context.interruptedFlights?.retrievedAt&&<small className="daily-comparison-basis">{new Intl.DateTimeFormat(lang,{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(context.interruptedFlights.retrievedAt))} KST · {({ko:'수집',en:'Collected',zh:'采集',ja:'取得'})[lang]}</small>}{context.interruptedFlights?<InterruptedFlightReferences context={context} lang={lang}/>:<><GlanceWeekComparison basisOnly={inHero} total={context.flights} day={context.day} scope={context.scope} reference={context.weekReference} pending={context.weekPending} kind="flights" lang={lang}/>{context.flightBaseline?<div className="focus-flight-comparison"><DailyAverageComparison basisOnly={inHero} marker="②" showCountSymbol={lang!=='ko'} basis={context.flightBaseline.evidence?<ComparisonBasisText data={context.flightBaseline.evidence} lang={lang}/>:context.flightBaseline.basis??t('수집분 일평균','collected-day average','已采集日均')} mean={context.flightBaseline.mean} delta={context.flightBaseline.delta} percent={context.flightBaseline.percent} lang={lang}/></div>:<div className="focus-flight-comparison"><span className="daily-comparison-change">② {chineseText(lang,context.comparisonPending?t('비교자료 확인 중','Checking comparison','正在确认对比资料'):t('비교 불가','Comparison unavailable','无法比较'))}</span><small className="daily-comparison-basis">{chineseText(lang,context.comparisonPending?t('수집분 일평균 확인 중','Checking collected-day average','正在确认已采集日均'):t('같은 기준의 수집분 일평균 없음','Same-basis collected-day average unavailable','缺少同口径的已采集日均'))}</small></div>}</>}</div></div></div>{!inHero&&<><div className="focus-selected-country-stack"><SelectedCountryChanges lang={lang} context={context}/><TodayReturnContext lang={lang} context={context}/></div><PreparationBrief lang={lang} flights={context.eventFlights}/></>}{lang!=='ko'&&<details className="focus-report-basis"><summary>{chineseText(lang,t("숫자 비교 기준","Comparison basis","数字比较依据"))}</summary><small>{chineseText(lang,t(`예상 출국객 ${context.passengers===null?'확인 중':people.format(context.passengers)}명 + 예상 환승객 ${context.transferPassengers===null?'확인 중':people.format(context.transferPassengers)}명. 환승은 도착 기준 예보이며, 중복을 제거한 공식 총출국객 수가 아닙니다. 선택일 하루 합계 ÷ 1일과 비교합니다. `,`Forecast departing passengers ${context.passengers===null?'checking':people.format(context.passengers)} + forecast transfer passengers ${context.transferPassengers===null?'checking':people.format(context.transferPassengers)}. Transfers are arrival-based forecasts; this is not an official deduplicated total of departing passengers. Compare the selected-day sum ÷ 1 day. `,`预计出境旅客${context.passengers===null?'确认中':people.format(context.passengers)}人 + 预计中转旅客${context.transferPassengers===null?'确认中':people.format(context.transferPassengers)}人。中转为按抵达日期统计的预测，并非去重后的官方出境旅客总数。对比所选日期合计 ÷ 1天。 `))}{chineseText(lang,context.passengerBaseline?.status==='COMPLETE'?t(`${context.passengerBaseline.start} ~ ${context.passengerBaseline.end} 전체 ${context.passengerBaseline.completeDays}일의 같은 합산 기준 일평균`,`Daily average using the same sum across all ${context.passengerBaseline.completeDays} days, ${context.passengerBaseline.start} ~ ${context.passengerBaseline.end}`,`${context.passengerBaseline.start} ~ ${context.passengerBaseline.end}全部${context.passengerBaseline.completeDays}天按相同合计口径计算的日均`):t(`전월 수집일 기준 평균은 출국·환승 예보가 모두 완전한 날짜의 합계만 그 날짜 수로 나눈 값입니다. 월전체 평균이 아니며 누락일을 0으로 계산하지 않습니다.${context.passengerBaseline?.missingDates.length?` 미확인 날짜: ${context.passengerBaseline.missingDates.join(', ')}`:''}`,`The prior-month collected-days average sums only dates with complete departure and transfer forecasts, then divides by the number of those dates. It is not a full-month average; missing days are not treated as zero.${context.passengerBaseline?.missingDates.length?` Unconfirmed dates: ${context.passengerBaseline.missingDates.join(', ')}`:''}`,`上月已采集日期的平均值仅汇总出境和中转预报均完整的日期，再除以这些日期的天数。这不是全月平均值，缺失日期不按零计算。${context.passengerBaseline?.missingDates.length?` 未确认日期：${context.passengerBaseline.missingDates.join(', ')}`:''}`))}.</small><small>{chineseText(lang,context.flightBaseline?t(`항공편: ${context.flightBaseline.start} ~ ${context.flightBaseline.end} · ${context.flightBaseline.days}일 일평균 ${number.format(context.flightBaseline.mean)}편 대비`,`Flights: ${context.flightBaseline.start} ~ ${context.flightBaseline.end} · vs. a ${context.flightBaseline.days}-day average of ${number.format(context.flightBaseline.mean)} flights/day`,`航班：${context.flightBaseline.start} ~ ${context.flightBaseline.end} · 与${context.flightBaseline.days}天日均${number.format(context.flightBaseline.mean)}班比较`):t('비교 가능한 일평균 자료 확인 중','Checking comparable daily averages','正在确认可比较的日均资料'))} · {chineseText(lang,t('항공편 수는 승객 수가 아닙니다.','Flight counts are not passenger counts.','航班数量不等于旅客人数。'))}</small></details>}</section>;
}
export default function AirportFocusPreview({lang='ko',previewMetrics}:{lang?:Lang;previewMetrics:{trends:FocusTrend[];checkedAt:string}}){
 const searchParams=useSearchParams();
 const requestedView=searchParams.get('view');
 const [prepareTarget,setPrepareTarget]=useState(searchParams.get('section')??'');
 const initialTab:Tab=tabs.some(([id])=>id===requestedView)?requestedView as Tab:'home';
 const [tab,setTab]=useState<Tab>(initialTab),[date,setDate]=useState<string|null>('2026-10-19');
 const [terminal,setTerminal]=useState<Terminal>('all'),[concourse,setConcourse]=useState(false),[section,setSection]=useState<AirportSection>('now'),[industry,setIndustry]=useState<IndustryId>('beauty');
 const bottomNavigationRef=useBottomNavigationViewport();
 useGlassNavigation(bottomNavigationRef,tab);
 const navIcons:Record<Tab,string>={home:'airport-glance',status:'airport',countries:'where-to',prepare:'today',more:'more'};
 const select=(next:Tab,target='')=>{setPrepareTarget(target);setTab(next);window.scrollTo({top:0,behavior:'instant'});};
 return <AirportFocusData.Provider value={{asOf:holidays.asOfKST,trends:previewMetrics.trends,checkedAt:previewMetrics.checkedAt,preview:true,failed:false}}><div className="airport-focus-shell"><a href="#focus-main" className="sr-only">{chineseText(lang,"본문으로 이동")}</a><header className="focus-header"><a href={`/${lang}`} className="focus-brand">KORETAIL</a><span>{chineseText(lang,"공항의 오늘과 다음")}</span><small>{chineseText(lang,"승인 전 시안")}</small></header><nav className="focus-navigation" aria-label={chineseText(lang,"공항 주요 메뉴")}>{tabs.map(([id,label])=><button key={id} onClick={()=>select(id)} aria-current={tab===id?'page':undefined}>{chineseText(lang,label)}</button>)}</nav><div className="app focus-mobile-navigation"><nav ref={bottomNavigationRef} className="bottom-nav glass-nav" aria-label={chineseText(lang,"공항 주요 메뉴")} style={{gridTemplateColumns:'repeat(5,minmax(0,1fr))'}}><span className="glass-nav-indicator" aria-hidden="true"/>{tabs.map(([id,label])=><a key={id} href={`/${lang}/airport-focus-preview?view=${id}`} className={tab===id?'active':''} aria-current={tab===id?'page':undefined} aria-label={chineseText(lang,label)} onClick={event=>{if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();select(id);}}><NavigationIcon name={navIcons[id]}/><span>{chineseText(lang,label)}</span></a>)}</nav></div><main id="focus-main"><p className="focus-preview-note">{chineseText(lang,"승인 전 시안 · 10월 19일 실제 공항 자료 재현. 10월 20일 자료는 검수 환경에서 불러오지 못했습니다. 월별 흐름·휴일은 10월 20일 확인본입니다.")}</p>{tab==='home'&&<AirportGlancePreview lang={lang} published hideRepeatedFlightSummary hideRepeatedPassengerSummary selectedDate={date} onDateChange={setDate} artworkSrc="/images/airport-glance/approval-v2-1448.webp" artworkSrcSet={[480,960,1100,1200,1448].map(width=>`/images/airport-glance/approval-v2-${width}.webp ${width}w`).join(', ')} artworkNote="구조 이해를 위한 모형 · 항공기 위치는 실제 운항 현황이 아닙니다" overviewHeading={context=><OverviewHeadline lang={lang} context={context} onCountries={()=>select('countries')} onPrepare={()=>select('prepare')}/>} trailingContent={({summary,now,scope})=><HomeCheckpointWaits summary={summary} now={now} lang={lang} scope={scope}/>} overviewExtras={<div className="focus-forward"><HolidayList lang={lang} onMore={()=>select('prepare')}/><section className="focus-staff-links"><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"근무 중 확인")}</h2><p>{chineseText(lang,"터미널·시간대 정보와 고객 안내에 필요한 공식 소식을 확인하세요.")}</p><button onClick={()=>select('status')}>{chineseText(lang,"터미널·시간대 확인 ↗")}</button><a href={`/${lang}/airport-news`}>{chineseText(lang,"관세·면세 공식 소식 ↗")}</a><button onClick={()=>select('prepare','arrival')}>{chineseText(lang,"도착국 반입 면세한도 ↗")}</button></section></div>}/>}{tab==='status'&&<AirportSceneArtwork.Provider value="/airport-models/approval-v3"><RoutePassengerPlacement.Provider value={<button className="focus-country-jump" onClick={()=>select('countries')}>{chineseText(lang,"국가별 월 여객 비교는 국가별 흐름에서 보기 ↗")}</button>}><AirportView lang={lang} terminal={terminal} setTerminal={setTerminal} concourse={concourse} setConcourse={setConcourse} section={section} setSection={setSection} date={date} setDate={setDate} industry={industry} setIndustry={setIndustry} industryContext={<StaffCalendarContext lang={lang} onMore={()=>select('prepare')}/>}/></RoutePassengerPlacement.Provider></AirportSceneArtwork.Provider>} {tab==='countries'&&<div className="focus-detail"><h1 data-heading="page"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,({ko:'T1 + T2 국가별 흐름',en:'T1 + T2 Route-country trends',zh:'T1 + T2 航线国家趋势',ja:'T1 + T2 路線国別の推移'})[lang])}</h1><MonthlyAirportScope lang={lang}/><p className="focus-lead">{chineseText(lang,"어느 노선의 흐름이 달라졌는지, 월별 실적으로 확인합니다.")}</p><CountryBriefing lang={lang} month={(date??'2026-10-19').slice(0,7)}/><AirportRouteCountryPassengers lang={lang} month={(date??'2026-10-19').slice(0,7)} terminal="all"/><CountryTrends full lang={lang}/></div>}{tab==='prepare'&&<div className="focus-detail"><h1 data-heading="page"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"미리 준비")}</h1><p className="focus-lead">{chineseText(lang,"다가오는 휴일과 공식 안내를 미리 확인하세요.")}</p><PreparationArrivalLink lang={lang} onClick={()=>setPrepareTarget('arrival')}/><HolidayList lang={lang} full/><ArrivalAllowancesPreview lang={lang} scrollOnMount={prepareTarget==='arrival'}/><a className="focus-related" href={`/${lang}/airport-news`}>{chineseText(lang,"관세·면세 공식 소식 확인 ↗")}</a></div>}{tab==='more'&&<div className="focus-detail"><h1 data-heading="page"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"더보기")}</h1><div className="focus-more-links"><a href={`/${lang}/more`}>{chineseText(lang,"출처·자료 한계 및 설정 ↗")}</a></div></div>}</main><footer className="focus-footer">{chineseText(lang,"KORETAIL · 공식 자료를 읽기 쉽게, 판단은 근거와 함께.")}</footer></div></AirportFocusData.Provider>;
}
