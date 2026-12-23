'use client';
import {AirportFocusShell} from './airport-focus-shell';
import {GlanceIcon} from './glance-icons';
import {AirportGlanceInsights} from './airport-period-insights';
import {SellerVisitChoice,ShiftOpening} from './shift-entry';
import {useEffect,useState,type ComponentProps} from 'react';
import dynamic from 'next/dynamic';
import {FocusLiveData} from './airport-focus-live-data';
import AirportGlance from './airport-glance-preview';
import {useAirportHashReveal} from './use-airport-hash-reveal';
import {OverviewHeadline} from './airport-focus-preview';
import {HolidayList} from './holiday-list';
import './preparation-calendar.css';
import {useLiveSummary} from './live-summary';
import type {Lang} from './retailpulse-data';
import {airportFocusCopy} from './airport-focus-copy';
import {deviceAirportScope} from '../lib/airport-scope-preference';
import type {GlanceWeekReference} from '../lib/glance-week-comparison';
import {useFlights} from './flights-client';
import {usePreparedMonth} from './use-prepared-month';
import {usePresentationClock} from './presentation-clock';
const ShiftBriefing=dynamic(()=>import('./shift-briefing'));
function go(lang:Lang,slug:string,date?:string|null){const query=new URLSearchParams();if((lang==='ko'||lang==='zh'||lang==='en')&&slug==='airport-countries')query.set('mode','passengers');if(date)query.set('date',date);window.location.assign(`/${lang}/${slug}${query.size?'?'+query:''}`);}
export function AirportFocusGlance(props:ComponentProps<typeof AirportGlance>){
 useAirportHashReveal('destinations');
 useAirportHashReveal('today-changes');
 const {lang,selectedDate,industry=null,onIndustryChange,onDateChange,onScopeChange}=props;
 const copy=airportFocusCopy(lang);
 const summary=useLiveSummary(selectedDate??null),day=selectedDate??summary?.serviceDateKst??'';
 const loaded=useFlights(day||null),payload=loaded?.status==='OK'?loaded.payload:null;
 const clock=usePresentationClock(summary?.generatedAt??'1970-01-01T00:00:00Z');
 // The overview stays mounted across tabs. Share its comparison read so opening
 // a briefing does not create a second week-reference request or a second cache.
 // Each completed flight read renews its witness, even when the cached timestamp is unchanged.
 const weekReference=usePreparedMonth<{status:string;month:string;data:GlanceWeekReference|null}>(day,`/api/live/glance-week-reference?date=${encodeURIComponent(day)}`,loaded!==undefined?day.slice(0,7):'',loaded);
 const rawReference=weekReference.reply?.data;
 const safeReference=rawReference?.selectedFlightSnapshot&&payload?.basis!=='COLLECTED_FLIGHT_RECORDS'?{...rawReference,selectedFlights:null,selectedFlightSnapshot:undefined}:rawReference;
 const [preferredTerminal,setPreferredTerminal]=useState<'T1'|'T2'|'all'>('all');
 useEffect(()=>{const restore=()=>{const scope=deviceAirportScope();setPreferredTerminal(scope==='CONCOURSE'?'T1':scope);};restore();window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);},[]);
 const dateCopy={ko:{date:'날짜',today:'오늘',missing:'조회 날짜를 확인하지 못했습니다. 날짜를 선택해 다시 확인해 주세요.'},en:{date:'Date',today:'Today',missing:'The service date could not be verified. Select a date to try again.'},zh:{date:'日期',today:'今天',missing:'无法确认查询日期，请选择日期重试。'},ja:{date:'日付',today:'今日',missing:'表示日を確認できませんでした。日付を選んで再度ご確認ください。'}}[lang];
 const resources=lang==='ko'?<nav className="shift-resources" aria-label={copy.staff}>
   <h3>{copy.staff}</h3>
   <a href={'/ko/airport'+(selectedDate?'?date='+encodeURIComponent(selectedDate):'')}><GlanceIcon name="clock"/><span>시간대별 공항현황<small>출국장 대기와 승객 예보</small></span><GlanceIcon name="right" size={17}/></a>
   <a href={`/${lang}/airport-news`}><GlanceIcon name="board"/><span>관세·면세 소식<small>공식 공지와 변경 사항</small></span><GlanceIcon name="right" size={17}/></a>
   <a href={`/${lang}/airport-prepare#arrival-allowances`}><GlanceIcon name="tasks"/><span>도착국 면세한도<small>국가별 반입 기준 확인</small></span><GlanceIcon name="right" size={17}/></a>
 </nav>:null;
 const briefing=<>
  <ShiftOpening lang={lang} missing={!day&&summary===null}/>
  <div className="shift-panel-controls"><label>{dateCopy.date}<input name="shift-date" autoComplete="off" type="date" value={day} onChange={event=>{if(event.target.value)onDateChange?.(event.target.value);}}/></label><button type="button" onClick={()=>onDateChange?.(null)}>{dateCopy.today}</button><span>KST</span></div>
  {!day&&summary===null?<p className="shift-panel-status" role="status">{dateCopy.missing}</p>:onIndustryChange&&<ShiftBriefing onDateChange={onDateChange} resources={resources} lang={lang} day={day} selectedSummary={summary} industry={industry} onIndustryChange={onIndustryChange} preferredTerminal={preferredTerminal} flights={loaded===undefined?undefined:payload} weekReference={safeReference?.day===day?safeReference:null} nowIso={Number.isFinite(clock)?new Date(clock).toISOString():'1970-01-01T00:00:00Z'}/>}
 </>;
 return <AirportGlanceInsights lang={lang} date={selectedDate} briefing={briefing}><FocusLiveData date={selectedDate} home><AirportFocusShell><AirportGlance {...props} sharedWeekReference={weekReference} onScopeChange={scope=>{setPreferredTerminal(scope==='CONCOURSE'?'T1':scope);onScopeChange?.(scope);}} hideTitle published hideRepeatedFlightSummary hideRepeatedPassengerSummary artworkSrc="/images/airport-glance/approval-v2-1448.webp" artworkSrcSet={[480,960,1100,1200,1448].map(width=>`/images/airport-glance/approval-v2-${width}.webp ${width}w`).join(', ')} artworkSizes="(max-width:365px) calc(100vw - 28px), (max-width:820px) calc(100vw - 36px), (max-width:848px) calc(100vw - 48px), 800px" artworkNote={copy.model} overviewHeading={context=><OverviewHeadline lang={lang} context={context} onCountries={()=>go(lang,'airport-countries',selectedDate)} onPrepare={()=>go(lang,'airport-prepare')}/>} overviewExtras={<div className="focus-forward"><HolidayList lang={lang} onMore={()=>go(lang,'airport-prepare')}/>{lang==='ko'&&<SellerVisitChoice origin="home"/>}{lang!=='ko'&&<section className="focus-staff-links"><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{copy.staff}</h2><p>{copy.staffHelp}</p><a href={`/${lang}/airport${selectedDate?`?date=${encodeURIComponent(selectedDate)}`:''}`}>{copy.terminal}</a><a href={`/${lang}/airport-news`}>{copy.news}</a><a href={`/${lang}/airport-prepare#arrival-allowances`}>{copy.allowances}</a></section>}</div>}/></AirportFocusShell></FocusLiveData></AirportGlanceInsights>;
}
