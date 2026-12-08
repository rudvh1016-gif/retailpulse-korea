'use client';
import {AirportGlanceInsights,AirportCountryInsights} from './airport-period-insights';
import {AirportTravelOverview} from './airport-travel-overview';
import {mergeAirportTravelSnapshot,projectAirportTravelSnapshot,type AirportTravelSnapshot} from '../lib/airport-travel-snapshot';
import {kstDayOf} from '../lib/kst';
import {HomeCheckpointWaits} from './home-checkpoint-waits';
import {MonthlyAirportScope} from './monthly-airport-scope';
import {useEffect,useState,type ComponentProps} from 'react';
import dynamic from 'next/dynamic';
import {FocusLiveData} from './airport-focus-live-data';
import AirportGlance from './airport-glance-preview';
import type {AirportView as AirportViewComponent} from './airport-view';
const AirportView=dynamic(()=>import('./airport-view').then(module=>module.AirportView));
import {AirportSceneArtwork} from './airport-scene-model';
import {AirportRouteCountryPassengers,RoutePassengerPlacement} from './airport-route-country-passengers';
import {useAirportHashReveal} from './use-airport-hash-reveal';
import {CountryBriefing,CountryTrends,HolidayList,OverviewHeadline} from './airport-focus-preview';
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
export function AirportFocusGlance({initialTravelSnapshot=null,initialTravelAt, ...props}:ComponentProps<typeof AirportGlance> & {initialTravelSnapshot?:AirportTravelSnapshot|null; initialTravelAt?:number}){
 const {lang,selectedDate,industry=null,onIndustryChange,onDateChange,onScopeChange}=props;
 const copy=airportFocusCopy(lang);
 const summary=useLiveSummary(selectedDate??null),day=selectedDate??summary?.serviceDateKst??'';
 const loaded=useFlights(day||null),payload=loaded?.status==='OK'?loaded.payload:null;
 const clock=usePresentationClock(summary?.generatedAt??new Date(initialTravelAt??0).toISOString());
 const now=Number.isFinite(clock)?clock:initialTravelAt??0;
 const [overview,setOverview]=useState({source:summary, snapshot:initialTravelSnapshot??{}});
 const newTodaySummary=summary?.dayRelation==='TODAY'&&summary!==overview.source;
 const retainedOverview=newTodaySummary
  ? mergeAirportTravelSnapshot(overview.snapshot,projectAirportTravelSnapshot(summary,null,null,now))
  : overview.snapshot;
 if(newTodaySummary)setOverview({source:summary,snapshot:retainedOverview});
 const hasOverview=Boolean(retainedOverview.passengers||retainedOverview.flights||retainedOverview.wait||retainedOverview.routes);
 const showDetail=!initialTravelSnapshot||!hasOverview||Boolean(summary&&payload)||Boolean(selectedDate&&summary!==undefined);

 // The overview stays mounted across tabs. Share its comparison read so opening
 // a briefing does not create a second week-reference request or a second cache.
 const weekReference=usePreparedMonth<{status:string;month:string;data:GlanceWeekReference|null}>(day,`/api/live/glance-week-reference?date=${encodeURIComponent(day)}`,loaded!==undefined?day.slice(0,7):'',`${day}:${payload?.generatedAt??''}:${payload?.basis??''}`);
 const rawReference=weekReference.reply?.data;
 const safeReference=rawReference?.selectedFlightSnapshot&&payload?.basis!=='COLLECTED_FLIGHT_RECORDS'?{...rawReference,selectedFlights:null,selectedFlightSnapshot:undefined}:rawReference;
 const [preferredTerminal,setPreferredTerminal]=useState<'T1'|'T2'>('T1');
 useEffect(()=>{const restore=()=>setPreferredTerminal(deviceAirportScope()==='T2'?'T2':'T1');restore();window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);},[]);
 const dateCopy={ko:{date:'날짜',today:'오늘',missing:'조회 날짜를 확인하지 못했습니다. 날짜를 선택해 다시 확인해 주세요.'},en:{date:'Date',today:'Today',missing:'The service date could not be verified. Select a date to try again.'},zh:{date:'日期',today:'今天',missing:'无法确认查询日期，请选择日期重试。'},ja:{date:'日付',today:'今日',missing:'表示日を確認できませんでした。日付を選んで再度ご確認ください。'}}[lang];
 const briefing=<>
  <div className="shift-panel-controls"><label>{dateCopy.date}<input name="shift-date" autoComplete="off" type="date" value={day} onChange={event=>{if(event.target.value)onDateChange?.(event.target.value);}}/></label><button type="button" onClick={()=>onDateChange?.(null)}>{dateCopy.today}</button><span>KST</span></div>
  {!day&&summary===null?<p className="shift-panel-status" role="status">{dateCopy.missing}</p>:onIndustryChange&&<ShiftBriefing lang={lang} day={day} selectedSummary={summary} industry={industry} onIndustryChange={onIndustryChange} preferredTerminal={preferredTerminal} flights={loaded===undefined?undefined:payload} weekReference={safeReference?.day===day?safeReference:null} nowIso={Number.isFinite(clock)?new Date(clock).toISOString():'1970-01-01T00:00:00Z'}/>}
 </>;
 return <AirportGlanceInsights lang={lang} date={selectedDate} briefing={briefing}><AirportTravelOverview lang={lang} snapshot={retainedOverview} today={kstDayOf(new Date(now).toISOString())} now={now}/>{showDetail&&<FocusLiveData date={selectedDate} home><div className="airport-focus-shell airport-focus-operating"><AirportGlance {...props} sharedWeekReference={weekReference} onScopeChange={scope=>{setPreferredTerminal(scope==='T2'?'T2':'T1');onScopeChange?.(scope);}} hideTitle published hideRepeatedFlightSummary hideRepeatedPassengerSummary artworkSrc="/images/airport-glance/approval-v2-1448.webp" artworkSrcSet={[480,960,1100,1200,1448].map(width=>`/images/airport-glance/approval-v2-${width}.webp ${width}w`).join(', ')} artworkSizes="(max-width:365px) calc(100vw - 28px), (max-width:820px) calc(100vw - 36px), (max-width:848px) calc(100vw - 48px), 800px" artworkNote={copy.model} overviewHeading={context=><OverviewHeadline lang={lang} context={context} travelCopy onCountries={()=>go(lang,'airport-countries',selectedDate)} onPrepare={()=>go(lang,'airport-prepare')}/>} trailingContent={({summary,now,scope})=><HomeCheckpointWaits summary={summary} now={now} lang={lang} scope={scope}/>} overviewExtras={<div className="focus-forward"><HolidayList lang={lang} onMore={()=>go(lang,'airport-prepare')}/><section className="focus-staff-links"><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{copy.staff}</h2><p>{copy.staffHelp}</p><a href={`/${lang}/airport${selectedDate?`?date=${encodeURIComponent(selectedDate)}`:''}`}>{copy.terminal}</a><a href={`/${lang}/airport-news`}>{copy.news}</a><a href={`/${lang}/airport-prepare#arrival-allowances`}>{copy.allowances}</a></section></div>}/></div></FocusLiveData>}</AirportGlanceInsights>;
}
export function AirportFocusStatus(props:ComponentProps<typeof AirportViewComponent>){
 const copy=airportFocusCopy(props.lang);
 return <FocusLiveData date={props.date}><div className="airport-focus-shell airport-focus-operating"><AirportSceneArtwork.Provider value="/airport-models/approval-v3"><RoutePassengerPlacement.Provider value={<a className="focus-country-jump" href={`/${props.lang}/airport-countries?mode=passengers${props.date?`&date=${props.date}`:''}`}>{copy.countryJump}</a>}><AirportView {...props}/></RoutePassengerPlacement.Provider></AirportSceneArtwork.Provider></div></FocusLiveData>;
}
function CountryContents({lang,date}:{lang:Lang;date:string|null}){
 useAirportHashReveal('airport-route-passengers');
 const copy=airportFocusCopy(lang);
 const today=useLiveSummary(date)?.todayKst??'',month=(date||today).slice(0,7);
 return <div className="airport-focus-shell airport-focus-operating"><div className="focus-detail">{lang!=='ko'&&lang!=='zh'&&lang!=='en'&&<h1 data-heading="page"><span className="heading-marker" aria-hidden="true"/>{({ko:'T1 + T2 국가별 흐름',en:'T1 + T2 Route-country trends',zh:'T1 + T2 航线国家趋势',ja:'T1 + T2 路線国別の推移'})[lang]}</h1>}<MonthlyAirportScope lang={lang}/><p className="focus-lead">{copy.countriesHelp}</p>{month&&<><CountryBriefing lang={lang} month={month}/><AirportRouteCountryPassengers lang={lang} month={month} terminal="all"/></>}<CountryTrends full lang={lang}/></div></div>;
}
export function AirportCountryFlow({lang,date}:{lang:Lang;date:string|null}){return <AirportCountryInsights lang={lang} date={date}><FocusLiveData date={date}><CountryContents lang={lang} date={date}/></FocusLiveData></AirportCountryInsights>;}
