'use client';
import {groupHolidayDates} from '../lib/holiday-dates';
import {chineseText} from '../lib/chinese-ui';
import type {Lang} from './retailpulse-data';
import {useContext,useState} from 'react';
import {PreparationCalendar} from './preparation-calendar';
import {preparationEvents,preparationEventsInMonth,preparationFlagCode} from '../lib/preparation-calendar';
import {CountryFlag} from './airport-country-flag';
import {PreparationEventSource,preparationDescription} from './preparation-event-source';
import {EventCountryFlights} from './event-country-flights';
import {useBriefPlan} from './airport-brief-plan';
import {planningHolidays} from '../lib/holiday-flight-brief';
import {KoreanVacationContext} from './korean-vacation-context';
import {HolidayFlights,useAirportFocusData} from './airport-focus-data';
import holidays from '../data/airport-focus-preview/holidays.json';
export default function HolidayList({full=false,onMore,lang='ko'}:{full?:boolean;onMore?:()=>void;lang?:Lang}){
 const home=useContext(HolidayFlights);
 const flights=home?.flights;
 const plan=useBriefPlan(!!home&&!full);
 const shown=new Set(plan?.weeks.map(event=>event.id));
 if(plan&&home){
  const day=home.flights.day;
  const counts=new Map(home.changes.map(row=>[row.label,row.count]));
  for(const event of planningHolidays(plan.events,day,day,plan.asOf,counts))shown.add(event.id);
 }
 const {asOf,calendarEvents,calendarReplacementScopes=[],calendarSources=[]}=useAirportFocusData();
 const [country,setCountry]=useState('all');
 const [selectedMonth,setSelectedMonth]=useState<string|null>(null);
 if(!asOf)return <p role="status">{chineseText(lang,"공식 기준 날짜를 확인하지 못해 휴일 목록을 표시하지 않았습니다.")}</p>;
 const events=preparationEvents(asOf,calendarEvents,calendarReplacementScopes);
 const month=selectedMonth??asOf.slice(0,7);
 const filtered=events.filter(event=>country==='all'||event.countryLabel===country);
 const monthEvents=preparationEventsInMonth(filtered,month);
 // The window includes today and 29 more KST calendar dates. Keep events
 // already underway, even if their start precedes today.
 const until=Date.parse(asOf)+30*86400000;
 const selected=filtered.filter(event=>!shown.has(event.id)&&event.isRepresentative!==false
   && (event.kind==='public_holiday'||full&&event.kind==='major_event')
   && event.end>=asOf && Date.parse(event.start)<until
  );
 const daysByHoliday=groupHolidayDates(selected,lang==='ko').slice(0,full?undefined:3);
 return <section className="focus-calendar" data-calendar-view={full?"agenda":"preview"} id="focus-holidays"><div className="focus-section-heading"><div><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,full?'국가별 공식 휴일·일정':'다가오는 국가별 휴일')}</h2><p>{chineseText(lang,full?'확인한 날짜와 적용 대상을 함께 봅니다.':'앞으로 30일, 먼저 확인할 일정')}</p></div>{onMore&&<button onClick={onMore}>{chineseText(lang,"30일 일정 보기 ↗")}</button>}</div>{full&&<label className="focus-country-filter">{chineseText(lang,"국가·지역 ")}<span className="preparation-country-glass"><select value={country} onChange={event=>setCountry(event.target.value)}><option value="all">{chineseText(lang,"전체")}</option>{[...new Set(events.map(event=>event.countryLabel))].sort((a,b)=>a.localeCompare(b,'ko')).map(label=><option key={label} value={label}>{chineseText(lang,label)}</option>)}</select></span></label>}{full&&<><PreparationCalendar lang={lang} key={country} events={monthEvents} month={month} today={asOf} onMonthChange={setSelectedMonth}/><h3 data-heading="subsection" className="preparation-list-title"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"다가오는 30일 일정")}</h3>{selected.length===0&&<p className="preparation-empty">{chineseText(lang,"앞으로 30일 동안 확인한 일정이 없습니다. 휴일이 없다는 뜻은 아니며 공식 자료를 확인해 주세요.")}</p>}</>}
 <ol className="focus-holiday-list" data-window-days="30">
  {daysByHoliday.map(({title:name,events})=>{
   const event=events[0];
   const countries=[...new Set(events.map(e=>e.countryLabel))];
   const days=Math.round((Date.parse(event.start)-Date.parse(asOf))/86400000);
   const countdown=<span className="focus-day-count">{chineseText(lang,days<0?'진행 중':days===0?'오늘':`D−${days}`)}</span>;
   const flag=<CountryFlag code={preparationFlagCode(event)}/>;
   const eventTitle=name;
   const title=<strong>{chineseText(lang,event.countryLabel)} <span>{chineseText(lang,eventTitle)}</span></strong>;
   const id=`holiday-${event.id}`;

   if(lang==='ko')return <li key={id} id={id} data-country={preparationFlagCode(event)} data-calendar-start={event.start}>
    <details className="kt-holiday-detail">
     <summary>
      {countries.length===1?flag:<span className="holiday-count">{countries.length}개국</span>}
      <span>{countries.length===1?title:<strong>{name}</strong>}
       <time dateTime={event.start} className="kt-local-date">{event.dateLabel_ko}</time>
       {countries.length>1&&<span className="holiday-countries">{countries.slice(0,3).join(' · ')}{countries.length>3?' 외 '+(countries.length-3)+'개국':''}</span>}
      </span>
      {countdown}<span className="sr-only">해당 국가와 적용 대상</span>
     </summary>
     <div className="kt-holiday-explanation">
      {countries.map(country=>{
       const item=events.find(e=>e.countryLabel===country)!;
       const scopes=[...new Set(events.filter(e=>e.countryLabel===country).map(e=>e.scope))];
       return <div key={country} id={item.id===event.id?undefined:'holiday-'+item.id} className="holiday-area">
        {countries.length>1&&<strong>{country}</strong>}
        <span>{scopes.length===1?scopes[0]:scopes.length+'개 지역'}</span>
        {flights&&!full&&<EventCountryFlights lang={lang} country={preparationFlagCode(item)} label={country} context={flights}/>}
       </div>;
      })}
     </div>
    </details>
   </li>;
   return <li key={id} id={id} data-calendar-start={event.start}>{flag}<div>{title}
    <p>{chineseText(lang,event.dateLabel_ko)}{!full&&<> · {chineseText(lang,event.scope)}</>}</p>
    <small className="focus-holiday-gloss">({preparationDescription(event,lang).meaning})</small>
    {!full&&event.cardSummary_ko&&<small>{chineseText(lang,event.cardSummary_ko)}</small>}
    {full?<PreparationEventSource event={event} lang={lang} className="focus-holiday-conditions"/>:<a href={event.sourceURL} target="_blank" rel="noreferrer">{chineseText(lang,"공식 날짜 확인 ↗")}</a>}
   </div>{countdown}</li>;
  })}
 </ol>
 <p className="focus-travel-note">{chineseText(lang,"입출국 집중 시점은 휴일만으로 확인할 수 없습니다.")}</p><details className="focus-calendar-source-notes"><summary>{chineseText(lang,"자료 출처·업데이트 안내")}</summary>{flights&&!full&&<KoreanVacationContext lang={lang} day={flights.day} asOf={asOf}/>}<small className="focus-source">{chineseText(lang,"일본·미국 연방·싱가포르 일정 자동 확인: ")}{chineseText(lang,calendarSources.length?calendarSources.map(source=>`${source.country==='JP'?'일본':source.country==='SG'?'싱가포르':'미국'} ${source.status==='VERIFIED'?'확인됨':source.status==='STALE'?'갱신 지연':'확인 대기'}${source.lastVerifiedAt?` (${source.lastVerifiedAt.slice(0,10)})`:''}`).join(' · '):'확인 대기')}<br/>{chineseText(lang,"일본·미국 연방·싱가포르 일정은 월 1회 자동 확인 대상입니다. 실패 시에는 7일 뒤 재확인하며 실제 성공일은 위 상태를 확인하세요. 한국·그 외 국가·지역별 방학은 표시된 확인일의 검토 자료이며 자동 신규 반영 전입니다.")}<br/>{chineseText(lang,"싱가포르: ")}<a href="https://data.gov.sg/datasets/d_8ef23381f9417e4d4254ee8b4dcdb176/view" target="_blank" rel="noreferrer">{chineseText(lang,"MOM · data.gov.sg 공식 공휴일")}</a> · <a href="https://data.gov.sg/open-data-licence" target="_blank" rel="noreferrer">Singapore Open Data Licence 1.0</a>{chineseText(lang," (수집일은 위 실제 성공일)")}<br/>{chineseText(lang,"일정 기준 ")}{chineseText(lang,asOf)}{chineseText(lang," · 공식 자료 확인 ")}{chineseText(lang,holidays.asOfKST)}{chineseText(lang," · D-day는 한국 날짜 기준 · 휴일은 현지 날짜 · 60개 국가·지역의 대표 공휴일 확인")}<br/>{chineseText(lang,"한국 KASI 자동 수집 성공 여부는 이 검토 자료로 확인할 수 없습니다. 에티오피아 일정은 확인 중입니다. 국가별 모든 휴일·방학을 확인한 목록은 아닙니다.")}</small>{full&&events.some(event=>event.kind==='major_event')&&<small>{chineseText(lang,"시험·대형 행사는 표시된 확인일의 수동 검토 일정이며 자동 갱신 대상이 아닙니다.")}</small>}</details></section>;
}
