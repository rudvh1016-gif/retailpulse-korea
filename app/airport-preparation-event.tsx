import {groupHolidayDates} from '../lib/holiday-dates';
import type {ReactNode} from 'react';
import type {BriefHoliday} from '../lib/holiday-flight-brief';
import type {Lang} from './retailpulse-data';
import {briefHoliday,briefText} from '../lib/brief-localization';
import {CountryFlag} from './airport-country-flag';
import {EventCountryFlights} from './event-country-flights';
import type {EventFlightContext} from '../lib/event-country-flights';

const locales={ko:'ko-KR',en:'en-US',zh:'zh-CN',ja:'ja-JP'} as const;
function EventDate({date,lang}:{date:string;lang:Lang}){
 // Holidays are civil dates, not instants: keep their weekday independent of the viewer's timezone.
 const weekday=new Intl.DateTimeFormat(locales[lang],{weekday:'long',timeZone:'Asia/Seoul'}).format(new Date(`${date}T12:00:00+09:00`));
 return <time className="focus-event-date" dateTime={date} translate="no">{date.slice(5).replace('-','/')}<small className="focus-event-weekday">({lang==='ko'?<>{weekday.slice(0,1)}<span className="weekday-tail">{weekday.slice(1)}</span></>:weekday})</small></time>;
}

/** A route-country metric belongs inside its matching country, not after the list. */
export function PreparationEvent({event,children,flights,planning=false,lang='ko'}:{event:BriefHoliday;children?:ReactNode;flights?:EventFlightContext;planning?:boolean;lang?:Lang}){
 const label=briefHoliday(event,lang);
 const title=label.name;
 // Keep partial-day exclusions visible; only shorten the exact reviewed source wording.
 const turkeyScope='공화국 기념일. 전날 10월 28일 오후 1시부터 휴일이나 이 카드에는 온종일인 29일만 표시합니다.';
 const timing=event.scope===turkeyScope?(lang==='ja'?'10/28 13時から祝日 · 表示は10/29のみ':briefText(lang,'10/28 13시부터 휴일 · 표시는 10/29만','Holiday starts 10/28 at 13:00 · only 10/29 shown','假期自10/28 13:00开始 · 仅显示10/29')):/오전|오후|반일|시간|\d{1,2}:\d{2}|\d+시|half.day|partial.day/i.test(event.scope)?label.scope:null;
 return <div className="focus-event-row focus-preparation-event" data-country={event.country}>
  <h4><b className="focus-event-country"><CountryFlag code={event.countryLabel==='괌'?'GU':event.countryLabel==='사이판'?'MP':event.country}/>{label.country}:</b> {title}</h4>
  {event.type==='bank_holiday'&&<small className="focus-event-scope">{lang==='ja'?'(金融機関)':briefText(lang,'(금융기관)','(Financial institutions)','(金融机构)')}</small>}
  <div className="focus-event-dates"><EventDate date={event.start} lang={lang}/>{event.end!==event.start&&<> ~ <wbr/><EventDate date={event.end} lang={lang}/></>}</div>
  {!planning&&flights&&<EventCountryFlights country={event.country} label={event.countryLabel} context={flights} lang={lang}/>}
  {timing&&<small className="focus-event-timing">{timing}</small>}
  {children}
  {planning&&flights&&<details className="focus-event-details">
   <summary>{lang==='ja'?'選択日の出発便':briefText(lang,'선택일 출발편','Selected-day departures','所选日期出发航班')}</summary>
   <EventCountryFlights country={event.country} label={event.countryLabel} context={flights} lang={lang}/>
  </details>}
 </div>;
}

export function PreparationEvents({events,flights,planning,lang}:{events:BriefHoliday[];flights?:EventFlightContext;planning?:boolean;lang:Lang}){
 return <>{groupHolidayDates(events,lang==='ko').map(({events:items,title})=>{
  const event=items[0];
  const countries=[...new Set(items.map(item=>item.countryLabel))];
  if(items.length===1)return <PreparationEvent key={event.id} event={event} flights={flights} planning={planning} lang={lang}/>;
  return <div key={event.id} className="focus-event-row focus-preparation-event">
   <h4>{title} · {countries.length}개국</h4>
   <div className="focus-event-dates"><EventDate date={event.start} lang={lang}/>{event.end!==event.start&&<> ~ <EventDate date={event.end} lang={lang}/></>}</div>
   <details className="focus-event-details"><summary>{countries.slice(0,3).join(' · ')}{countries.length>3?' 외 '+(countries.length-3)+'개국':''}</summary>
    {countries.map(country=>{
     const e=items.find(item=>item.countryLabel===country)!;
     return <div key={country}>{flights?<EventCountryFlights country={e.country} label={country} context={flights} lang={lang}/>:country}</div>;
    })}
   </details>
  </div>;
 })}</>;
}
