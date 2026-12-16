'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import type {MapFlight} from '../lib/airport-departure-map';
import { mappedFlight } from '../lib/t2-integration';
import { NumberGuide } from './t2-integration';
import {kstNowIsoOf} from '../lib/kst';
import type {Lang} from './retailpulse-data';

export function homeText(lang:Lang) {
  return (ko:string,en:string,zh:string,ja:string) => ({ko,en,zh,ja})[lang];
}

export function countryName(code:string|null,lang:Lang,names:Intl.DisplayNames) {
  if(!code) return homeText(lang)('미확인','Unknown','未确认','未確認');
  return names.of(code) ?? code;
}

type Props = {
  lang:Lang;
  departures?:MapFlight[];
  initialCountry?:string;
  collectedAt?:string|null;
  scopeLabel:string;
  pending:boolean;
  currentMinute?:string|null;
  integration?:{ day:string; verified:boolean };
};

const normalize=(value:string)=>value.normalize('NFKC').replace(/[\s-]+/g,'').toUpperCase();

export function GlanceSearch({lang,integration,currentMinute=null,departures,initialCountry,collectedAt,scopeLabel,pending}:Props) {
  const t=homeText(lang);
  const names=useMemo(()=>new Intl.DisplayNames([lang],{type:'region'}),[lang]);
  const [query,setQuery]=useState(initialCountry ? countryName(initialCountry,lang,names) : '');
  const [country,setCountry]=useState(initialCountry);
  const [chosen,setChosen]=useState<string|null>(null);
  const [limit,setLimit]=useState(40);
  // Freeze the requested lower bound, never move a list somebody is reading.
  const [from,setFrom]=useState<string|null>(null);
  const active=from&&currentMinute&&from.slice(0,10)===currentMinute.slice(0,10)?from:null;
  const scroll=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(chosen)scroll.current?.querySelector('.k-detail')?.scrollIntoView({block:'nearest'});
  },[chosen]);
  const integrated = !!integration?.verified;
  const rows=useMemo(()=>{
    const en=new Intl.DisplayNames(['en'],{type:'region'});
    const ko=new Intl.DisplayNames(['ko'],{type:'region'});
    return (departures??[]).map(flight=>{
      const dest=flight.destination;
      const place=(lang==='ko'?dest?.name:dest?.en) || flight.destinationCode || '—';
      const code=dest?.country??null;
      const countryLabel=countryName(code,lang,names);
      // Codeshare labels can name a marketing partner even on the operating KE row.
      const airline = integrated && flight.building==='T2' && /^KE\d{1,4}[A-Z]?$/.test(flight.flightNumber) ? '대한항공' : flight.airline;
      const fields=[flight.flightNumber,airline,flight.destinationCode,place,dest?.name,dest?.en,dest?.iata,
        countryLabel,code,code&&ko.of(code),code&&en.of(code)].map(field=>normalize(field??''));
      return {flight,airline,place,code,countryLabel,fields,time:kstNowIsoOf(flight.scheduledAt).slice(11,16)};
    }).sort((a,b)=>a.time.localeCompare(b.time)||a.flight.flightNumber.localeCompare(b.flight.flightNumber));
  },[departures,lang,names,integrated]);
  const term=normalize(query);
  const previous = integration && !country && /^OZ\d{3,4}$/.test(term);
  const mapped = previous && integration.verified && departures ? mappedFlight(term,integration.day,departures) : null;
  const matches=mapped ? rows.filter(row=>row.flight===mapped) : rows.filter(row=>country?row.code===country:!term||row.fields.some(value=>value.includes(term)));
  const filtered=active?matches.filter(row=>kstNowIsoOf(row.flight.scheduledAt).slice(0,16)>=active):matches;
  const select=(value:string)=>{
    setQuery(value);setCountry(undefined);setLimit(40);setChosen(null);
    if(scroll.current)scroll.current.scrollTop=0;
  };
  const gate=t('게이트','Gate','登机口','搭乗口');
  const loading=t('항공편 확인 중','Checking departures','航班确认中','出発便を確認中');
  const missing=t('선택한 날짜의 항공편 자료가 없습니다.','No departures available for this date.','所选日期无航班数据。','選択した日の出発便データはありません。');
  return <>
    <p className="k-hint">{scopeLabel} · {t('출발편','Departures','出发航班','出発便')}</p>
    <input className="k-search-input" type="search" autoComplete="off" value={query} onChange={e=>select(e.currentTarget.value)}
      aria-label={t('항공편 검색어','Search departures','搜索航班','出発便を検索')}
      placeholder={t('도시, 국가, 항공편명','City, country or flight number','城市、国家或航班号','都市・国・便名')}/>
    {integration && !country && <p className="k-note" role="status">{mapped ?
      <>{term} → {mapped.flightNumber} · 출발 예정</> :
      previous ? '변경편 미확인' :
      '이전 아시아나 편명 검색 · 예시 OZ132'}</p>}
    {integration && previous && !mapped && <NumberGuide key={term} day={integration.day}/>}
    {currentMinute&&departures&&<button type="button" className="shift-edit" style={{minHeight:44}} aria-pressed={!!active}
      onClick={()=>{setFrom(active?null:currentMinute);setChosen(null);}}>
      {active?active.slice(11)+' KST · '+t('이전 출발편도 보기','Include earlier flights','也显示此前航班','以前の便も表示'):t('지금부터 출발편 보기','Show departures from now','查看现在起的航班','今からの出発便を表示')}
    </button>}
    <div ref={scroll} className="k-results">
      <b role="status">{pending?loading:!departures?missing:filtered.length+t('편',' flights','班','便')}</b>
      {departures&&!filtered.length&&<p className="k-note">{t('일치하는 출발편이 없습니다.','No matching flights.','没有匹配的航班。','該当する出発便はありません。')}</p>}
      {filtered.slice(0,limit).map(({flight,airline,place,countryLabel,time})=>{
        const building=flight.building==='CONCOURSE'?t('탑승동','Concourse','登机楼','コンコース'):flight.building;
        return <div key={flight.id} className="k-result">
          <button type="button" className="k-flight" aria-expanded={chosen===flight.id} aria-controls={chosen===flight.id?'k-flight-detail':undefined} onClick={()=>setChosen(chosen===flight.id?null:flight.id)}>
            <b>{time}</b><span>{flight.flightNumber}</span>
            <span>{place}<small>{countryLabel}</small></span>
            <span>{building}<small>{gate} {flight.gate||'—'}</small></span>
          </button>
          {chosen===flight.id&&<div className="k-detail" id="k-flight-detail" role="status">
            <strong>{flight.flightNumber} · ICN → {flight.destination?.iata||place}</strong>
            <p>{airline||'—'} · {time} KST · {building} · {gate} {flight.gate||'—'}</p>
          </div>}
        </div>;
      })}
      {filtered.length>limit&&<button className="k-option" onClick={()=>setLimit(n=>n+40)}>{t('더 보기','Show more','查看更多','もっと見る')}</button>}
    </div>
    <p className="k-note">{collectedAt&&Number.isFinite(Date.parse(collectedAt))&&<>{kstNowIsoOf(collectedAt).slice(0,16).replace('T',' ')} KST · </>}
      {t('인천공항 수집 기준입니다. 실제 운항은 변경될 수 있습니다.','Incheon Airport records. Actual schedules may change.','仁川机场数据。实际航班可能有变动。','仁川空港の記録です。実際の運航は変更される場合があります。')}</p>
  </>;
}
