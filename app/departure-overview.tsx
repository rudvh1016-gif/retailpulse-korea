import {AirportClose,type CloseMonth} from './airport-close';
import {displayDate} from '../lib/display-date';
import { T2Integration, T2Notice } from './t2-integration';
import { integrationDay } from '../lib/t2-integration';
import {HeroComparisons} from './hero-comparisons';
import type {GlanceOverviewContext} from './airport-glance-preview';
import {CountryFlag} from './airport-country-flag';
import {type ReactNode,type PointerEvent as ReactPointerEvent,useContext, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {GlanceSlots} from './glance-slots';
import {WaitSettings} from './wait-settings';
import {GlanceIcon as Icon} from './glance-icons';
import {GlanceSearch, homeText, countryName} from './glance-search';
import type {MapFlight} from '../lib/airport-departure-map';
import type { GlanceScope } from '../lib/airport-glance';
import type { QueueHeatReading } from '../lib/airport-queue-heat';
import { CheckpointRanking } from './airport-wait-snapshot';
import { kstNowIsoOf } from '../lib/kst';
import type { ForecastBand } from './live-signals';
import type { Lang } from './retailpulse-data';

const labels = {
  ko: { passengers: '출국장 예상 승객', excludes: '환승 제외', collected: '수집', people: '명', peak: '예상 최다 시간', wait: '출국장 최장 대기', minute: '분', observed: '관측', checking: '자료 확인 중' },
  en: { passengers: 'Departure forecast', excludes: 'Excludes transfers', collected: 'collected', people: ' passengers', peak: 'Peak hour', wait: 'Longest waits by terminal', minute: ' min', observed: 'observed', checking: 'Checking data' },
  zh: { passengers: '出境大厅预计旅客', excludes: '不含中转', collected: '采集', people: '人', peak: '预计高峰', wait: '出境大厅最长等候', minute: '分钟', observed: '观测', checking: '数据确认中' },
  ja: { passengers: '出国場の予想旅客数', excludes: '乗継客を除く', collected: '取得', people: '人', peak: '予想ピーク', wait: '出国場の最長待ち時間', minute: '分', observed: '観測', checking: 'データ確認中' },
};

type Props = {
  checkpointDetails?:ReactNode;
  scopeNote?:string;
  closeMonth?:CloseMonth;
  afterForecast?:ReactNode;
  comparisons?:ReactNode;
  comparisonContext?:GlanceOverviewContext;
  evidence?:ReactNode;
  lang: Lang;
  day: string;
  scope: GlanceScope;
  now: number;
  pending: boolean;
  queues: QueueHeatReading[];
  passengers: number | null;
  forecastHref: string;
  forecastAt?: string | null;
  timeline?: ForecastBand[];
  generatedAt?: string | null;
  departures?: MapFlight[];
  countryHref?:string;
  destinations?: {country:string|null;flights:number}[];
  flightDate?: string | null;
  verifiedFlightDay?: string;
  comparisonFlights?:import('../lib/airport-departure-map').MapFlight[];
  scheduled?: number | null;
  transfers?: number | null;
  interrupted?: boolean;
  isToday?: boolean;
  onScope?: (scope: GlanceScope) => void;
  onDate?: (day:string|null) => void;
};

// Only an unbroken KST day can use the evenly spaced axis. The day total
// comes from the verified API aggregate, never from adding up these bars.
function hourlyProfile(day: string, bands?: ForecastBand[]) {
  const midnight = Date.parse(day + 'T00:00:00+09:00');
  const hour = 3_600_000;
  if (bands?.length !== 24 || !bands.every((band, i) =>
    Date.parse(band.targetStartAt) === midnight + i * hour &&
    Date.parse(band.targetEndAt) === midnight + (i + 1) * hour &&
    Number.isFinite(band.expectedPassengers) && band.expectedPassengers >= 0
  )) return null;
  const counts = bands.map(band => band.expectedPassengers);
  const peak = Math.max(...counts);
  if (!peak) return null;
  const first = counts.indexOf(peak);
  const hh = (n: number) => String(n).padStart(2, '0') + ':00';
  return { counts, peak, first, interval: hh(first) + '–' + hh(first + 1) };
}

type Sheet='search'|'settings'|'info'|'hours'|'date'|'countries'|'integration';

const two=(n:number)=>String(n).padStart(2,'0');
const range=(h:number)=>two(h)+':00–'+two(h+1)+':00';
const stamp=(value?:string|null)=>value&&Number.isFinite(Date.parse(value))?kstNowIsoOf(value).slice(0,16).replace('T',' '):null;

export function DepartureOverview(props:Props) {
  const {lang,day,scope,now,pending,forecastHref,forecastAt,timeline,departures,destinations,isToday}=props;
  const passengers=pending?null:props.passengers;
  const queues=pending||isToday===false?[]:props.queues;
  const {actions,mountRate,mountSettings}=useContext(GlanceSlots)??{};
  const c=labels[lang],t=homeText(lang);
  const [sheet,setSheet]=useState<Sheet|null>(null);
  const [country,setCountry]=useState<string>();
  const [pinned,setSelected]=useState<number>();
  const [hover,setHover]=useState<number>();
  const selected=hover??pinned;
  const scrubHour=(event:ReactPointerEvent<HTMLDivElement>)=>{
    if(!event.isPrimary||(event.pointerType!=='mouse'&&event.type==='pointermove'&&!event.buttons))return;
    const box=event.currentTarget.getBoundingClientRect();
    const index=Math.min(23,Math.max(0,Math.floor(24*(event.clientX-box.left)/Math.max(1,box.width))));
    if(event.pointerType==='mouse')setHover(index);
    else {setHover(undefined);setSelected(index);}
  };
  const dialog=useRef<HTMLDialogElement>(null);
  const search=(code?:string)=>{setCountry(code);setSheet('search');};
  useEffect(()=>{
    if(!sheet||!dialog.current)return;
    if(!dialog.current.open)dialog.current.showModal();
    dialog.current.scrollTop=0;
    if(sheet==='search'&&!country)dialog.current.querySelector('input')?.focus();
    else dialog.current.querySelector('button')?.focus();
  },[sheet,country]);

  // Historical, incomplete and unavailable data stay distinct from a real zero.
  const profile=passengers!==null?hourlyProfile(day,timeline):null;
  const format=new Intl.NumberFormat(lang).format;
  const retrieved=stamp(forecastAt);
  const asOf=stamp(props.generatedAt);
  const change = lang==='ko' && props.scopeNote ? integrationDay(day,now,scope) : null;
  const hasNotice = !!change;
  useEffect(()=>{
    if(sheet==='integration'&&!hasNotice)dialog.current?.close();
  },[sheet,hasNotice]);
  const flightStamp = stamp(props.flightDate);
  const verifiedT2 = change && !pending && !props.interrupted && flightStamp && props.flightDate && props.verifiedFlightDay===day
    && props.scheduled===departures?.length && Date.parse(props.flightDate)<=now ? departures : undefined;
  const dayText=day&&Number.isFinite(Date.parse(day))?new Intl.DateTimeFormat(lang==='ko'?'ko-KR':lang,{
    month:lang==='ko'?'long':'short',day:'numeric',weekday:'short',timeZone:'Asia/Seoul',
  }).format(new Date(day)):c.checking;
  const all=t('전체','All','全部','すべて');
  const scopeNames={all,T1:t('T1 본관','T1 main','T1主楼','T1 本館'),CONCOURSE:t('탑승동','Concourse','登机楼','コンコース'),T2:'T2'};
  const titles={
    integration:'T2 체크인 카운터 변경',
    search:t('항공편 검색','Flight search','航班搜索','フライト検索'),
    settings:t('조회 설정','Settings','查看设置','表示設定'),
    info:t('자료 기준과 출처','Data and sources','数据来源','データの出典'),
    hours:t('시간대별 출국장 예보','Hourly departure forecast','每小时出境预测','時間帯別出国予測'),
    date:t('조회 날짜','Select date','选择日期','日付を選択'),
    countries:t('목적지별 출발편','Departures by destination','按目的地出发','目的地別出発便'),
  };
  const allLink=t('전체 보기','View all','查看全部','すべて見る');
  const airport=t('인천국제공항공사','Incheon International Airport','仁川国际机场','仁川国際空港');
  const prepare=t('근무 준비','My shift','上班准备','勤務準備');
  const minuteLabel=t('출국장 대기 시간','Departure hall waits','出境等候时间','出国場の待ち時間');
  const forecastLabel=scope==='T1'||scope==='CONCOURSE'?t('탑승동 포함 · T1 공통 예보','Shared T1 forecast incl. concourse','含登机楼 · T1共用预测','コンコースを含むT1共通予測'):t('인천공항 공식 예보','Official forecast','仁川机场官方预测','仁川空港公式予測');
  const missing=pending?c.checking:t('자료 미확인','Unavailable','暂无数据','データなし');
  const waitHref='/'+lang+'/airport?terminal='+(scope==='CONCOURSE'?'T1':scope)+'&date='+day+'#airport-checkpoints-title';
  const brief=()=>{
    dialog.current?.close();
    const trigger=document.getElementById('airport-insight-tab-briefing');
    trigger?.click();
    window.scrollTo({top:0,behavior:'instant'});
  };
  const languageAndInstall=()=>{
    dialog.current?.close();
    const control=document.querySelector<HTMLSelectElement>('.k-settings-row .language-control select');
    control?.focus({preventScroll:true});
    control?.scrollIntoView({block:'center'});
  };
  const count=(value?:number|null)=>value==null?'—':format(value);
  const unit=t('편',' flights','班','便');
  const hour=selected??profile?.first??0;
  const periods=[t('새벽','Dawn','凌晨','未明'),t('오전','Morning','上午','午前'),t('오후','Afternoon','下午','午後'),t('저녁','Evening','晚上','夜')];
  const names=new Intl.DisplayNames([lang],{type:'region'});
  const known=destinations?.filter(d=>d.country)??[];
  const unknown=destinations?.find(d=>!d.country);
  const destinationsList=(full:boolean)=>known.slice(0,full?undefined:5).map(({country:code,flights})=>{
    const label=countryName(code,lang,names);
    return <button className="k-country" data-country={code} key={code} onClick={()=>search(code!)}>
      <span className="k-flag" aria-hidden="true">{code&&<CountryFlag code={code} size={24}/>}</span>
      <b>{label}</b><span className="k-share"><i style={{width:100*flights/(destinations?.[0]?.flights||1)+'%'}}/></span>
      <span>{count(flights)}{unit}</span><span>{departures?.length?Math.round(100*flights/departures.length)+'%':'—'}</span>
    </button>;
  });
  const searchButton=<button className="k-search" onClick={()=>search()} aria-label={titles.search}><Icon name="search" size={18}/><span>{t('항공편명, 도시, 국가 검색','Flight, city or country','搜索航班名、城市、国家','便名・都市・国を検索')}</span></button>;

  return <>
    {actions&&createPortal(<>
      {asOf&&<button className="k-asof" onClick={()=>setSheet('info')}>{asOf.slice(5).replace('-','.')} KST {t('기준','', '更新','時点')}</button>}
      {searchButton}
      <button className="k-round" onClick={()=>setSheet('settings')} aria-label={titles.settings}><Icon name="settings" size={21}/></button>
      <div className="k-exchange" ref={mountRate}/>
    </>,actions)}
    <div className="k-home" aria-busy={pending}>
      <button className="k-date" data-day={day} aria-haspopup="dialog" onClick={()=>setSheet('date')}><Icon name="date" size={18}/>{dayText}<Icon name="down" size={14}/></button>
      {change && <T2Notice onOpen={()=>setSheet('integration')}/>}
      <div className="k-tools">
        {props.scopeNote?<div role="group" className="k-tabs" aria-label="터미널">
          {(Object.keys(scopeNames) as GlanceScope[]).map(value=><button type="button" key={value}
            aria-label={value==='T1'?'T1':scopeNames[value]} aria-pressed={scope===value}
            onClick={()=>{setSelected(undefined);props.onScope?.(value);}}>
            {scopeNames[value]}{scope===value&&<i className="glance-selection-rule" aria-hidden="true"/>}
          </button>)}
        </div>:<div role="radiogroup" className="k-tabs" aria-label={t('요약 범위','Summary area','摘要范围','概要の範囲')}>
          {(Object.keys(scopeNames) as GlanceScope[]).map(value=><label key={value}>
            <input type="radio" name="summary-terminal" checked={scope===value} onChange={()=>{setSelected(undefined);props.onScope?.(value);}}/>
            <span>{scopeNames[value]}</span>
          </label>)}
        </div>}
        {searchButton}
      </div>
      {props.scopeNote&&scope==='CONCOURSE'&&<p className="k-scope-hint" data-testid="glance-shared-processing">{props.scopeNote}</p>}
      {props.scopeNote&&lang==='ko'&&props.isToday&&<AirportClose
        scan={props.comparisonContext?.exactFlightScan&&!props.comparisonContext.retainedFlightAt?props.comparisonContext.weekReference?.selectedCardSnapshot:undefined}
        flights={props.comparisonFlights} collected={props.flightDate} prepared={props.closeMonth} scope={scope==='CONCOURSE'?'T1':scope} today={day}/>}
      <div className="k-grid">
        <div className="k-hero">
          <div className="k-mascot" aria-hidden="true"/>
          <div className="k-forecast">
            <button className="k-label" onClick={()=>setSheet('info')}>{c.passengers}<Icon name="info" size={15}/></button>
            {passengers===null?<div className="k-empty-count">—</div>:<a className="departure-reading" href={forecastHref}>{count(passengers)}<small>{c.people}</small></a>}
            <p>{passengers!==null?forecastLabel:missing}{passengers!==null&&<> · {c.excludes}</>}</p>
          </div>
          <div className="k-metrics">
            <button onClick={()=>search()}><span>{props.interrupted?t('수집 운항편','Stored flights','已采集航班','収集便'):t('출발편','Departures','出发航班','出発便')}</span><b>{count(props.scheduled)}{props.scheduled!=null&&<small>{unit}</small>}</b></button>
            <button onClick={()=>setSheet('info')}><span>{t('환승 예상','Transfers','预计中转','乗継予測')}</span><b>{count(props.transfers)}{props.transfers!=null&&lang!=='en'&&<small>{c.people}</small>}</b></button>
            <button onClick={()=>setSheet('hours')}><span>{c.peak}</span><b>{profile?two(profile.first)+'–'+two(profile.first+1):'—'}{profile&&<small>{t('시','h','时','時')}</small>}</b></button>
          </div>
          {props.comparisonContext&&<HeroComparisons context={props.comparisonContext}>{props.evidence}</HeroComparisons>}
        </div>
        <nav className="k-quick" aria-label={t('바로가기','Shortcuts','快捷入口','ショートカット')}>
          <button onClick={()=>search()}><i><Icon name="board" size={24}/></i>{t('항공편','Flights','航班','フライト')}</button>
          <a href={`/${lang}/airport?section=mystore&terminal=${scope}`}><i><Icon name="stores" size={24}/></i>{t('매장·시설','Facilities','店铺·设施','店舗・施設')}</a>
          <button onClick={()=>setSheet('hours')} aria-haspopup="dialog"><i><Icon name="hourly" size={24}/></i>{t('시간별 예보','Hourly','分时预测','時間別予測')}</button>
          <button onClick={brief}><i><Icon name="tasks" size={24}/></i>{prepare}</button>
        </nav>
        <div className="k-side">
        <section className="k-panel k-waits" id="kt-checkpoints" aria-label={minuteLabel}>
          <div className="k-between"><a href={waitHref} className="k-heading">{minuteLabel}<Icon name="right" size={17}/></a>{lang==='ko'&&isToday&&<WaitSettings rows={queues} now={now} initial={scope==='CONCOURSE'?'T1':scope}/>}<a href={waitHref} className="k-link">{allLink}</a></div>
          <CheckpointRanking rows={queues} now={now} scope={scope} lang={lang} day={day}
            empty={pending||isToday?missing:t('오늘 관측한 대기 시간만 제공합니다.','Wait times are only available today.','仅提供今日观测的等候时间。','待ち時間は本日のみです。')}/>
          {props.checkpointDetails}
        </section>
        <section id="destinations" className="k-panel k-countries" aria-label={titles.countries}>
          <div className="k-between"><span className="k-heading">{t('주요 목적지','Top destinations','主要目的地','主な行き先')}</span><button className="k-link" onClick={()=>setSheet('countries')}>{allLink}</button></div>
          <p className="k-hint">{departures?.length?t('출발 '+departures.length+'편 중 목적지별 비중','Share of '+departures.length+' departures',departures.length+'班出发航班的占比','出発'+departures.length+'便の行き先別割合'):missing}</p>
          {destinationsList(false)}
        </section>
        </div>
        <section className="k-panel k-trend" aria-label={titles.hours}>
          <div className="k-between"><span className="k-heading">{titles.hours}</span><button className="k-link" onClick={()=>setSheet('hours')}>{t('표로 보기','View table','查看表格','表で見る')}</button></div>
          <p className="k-hint">{t('시간별 예상 출국객 · 대기시간은 별도 관측','Hourly passenger forecast · Waits measured separately','每小时预计出境人数 · 等候时间另行测量','時間別の予想出国者数・待ち時間は別途計測')}</p>
          {profile?<div className="departure-chart">
            <div className="departure-bars" onPointerEnter={scrubHour} onPointerDown={scrubHour} onPointerMove={scrubHour}
              onPointerLeave={()=>setHover(undefined)} onPointerCancel={()=>{setHover(undefined);setSelected(undefined);}}>
              {profile.counts.map((n,i)=><button key={i} aria-pressed={hour===i}
                onClick={event=>{event.currentTarget.focus({preventScroll:true});setSelected(i);}}
                onKeyDown={event=>{
                  if(event.key==='Escape'){setHover(undefined);setSelected(undefined);event.currentTarget.blur();}
                  if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
                    event.preventDefault();
                    const next=Math.max(0,Math.min(23,i+(event.key==='ArrowRight'?1:-1)));
                    setHover(undefined);setSelected(next);
                    event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
                  }
                }}
                aria-label={periods[Math.floor(i/6)]+' · '+range(i)+' · '+format(n)+c.people+(profile.peak===n?' · '+c.peak:'')}><i data-peak={profile.peak===n} style={{height:(n/profile.peak*100)+'%'}}/></button>)}
              {selected===undefined?<span className="departure-crest" aria-hidden="true" style={{left:`clamp(40px, ${(hour+.5)/24*100}%, 100% - 40px)`}}>{format(profile.peak)}{c.people}</span>:<span className="departure-count-tip" aria-hidden="true"
                style={{left:`clamp(86px, ${(hour+.5)/24*100}%, 100% - 86px)`}}>
                {range(hour)} <b>{format(profile.counts[hour])}{c.people}</b>
              </span>}
            </div>
            <div className="departure-hours" aria-hidden="true">{[0,6,12,18,24].map(h=><span key={h}>{two(h)}</span>)}</div>
            <div className="departure-peak" aria-live="polite">
              <div><span>{c.peak}</span><b>{profile.interval}</b><b>{format(profile.peak)}{c.people}</b></div>
              {hour!==profile.first&&<div><span>{t('선택 시간','Selected','已选时间','選択時間')}</span><b>{range(hour)}</b><b>{format(profile.counts[hour])}{c.people}</b></div>}
            </div>
          </div>:<p className="k-note">{missing}</p>}
        </section>
        {props.afterForecast}
      </div>
      {props.comparisons}
      <div className="k-sources">
        <span>{airport}{retrieved&&<> · {displayDate(retrieved.slice(0,4)===day.slice(0,4)?retrieved.slice(5):retrieved)} {c.collected}</>}</span>
        <button className="k-link" onClick={()=>setSheet('info')}>{t('자료 기준','Sources','资料来源','データ基準')}<Icon name="right" size={14}/></button>
      </div>
      {lang!=='ko'&&<div ref={mountSettings} className="k-settings-row"/>}
    </div>
    <dialog className={sheet==='integration'?'k-sheet t2-sheet':'k-sheet'} ref={dialog} aria-labelledby="k-title" onClose={()=>setSheet(null)} onClick={e=>{
      if(e.target===e.currentTarget){const box=e.currentTarget.getBoundingClientRect();
        if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)e.currentTarget.close();}
    }}>
      {sheet&&<>
        <div className="k-between"><strong id="k-title">{titles[sheet]}</strong><button className="k-round" onClick={()=>dialog.current?.close()} aria-label={t('닫기','Close','关闭','閉じる')}><Icon name="close"/></button></div>
        {sheet==='integration'&&change&&<T2Integration day={day} change={change} departures={verifiedT2}
          collected={flightStamp} openSearch={()=>search()} chooseDate={next=>{
            dialog.current?.close();
            setSelected(undefined);
            props.onDate?.(next);
          }}/>}
        {sheet==='search'&&<GlanceSearch integration={change && !change.preview ? {day,verified:!!verifiedT2} : undefined} currentMinute={isToday&&Number.isFinite(now)?kstNowIsoOf(new Date(now).toISOString()).slice(0,16):null} lang={lang} departures={departures} scopeLabel={dayText+' · '+scopeNames[scope]} initialCountry={country} collectedAt={props.flightDate} pending={pending}/>}
        {sheet==='countries'&&<div className="k-results">
          <p className="k-sheet-caption">{dayText} · {scopeNames[scope]} · {t('출발편 기준 · 승객 국적 아님','Departure routes, not passenger nationality','按出发航线，非旅客国籍','出発路線別・旅客の国籍ではありません')}</p>
          {destinationsList(true)}
          {unknown&&<div className="k-country" data-country="UNKNOWN"><span/><b>{countryName(null,lang,names)}</b><span/><span>{count(unknown.flights)}{unit}</span><span>{departures?.length?Math.round(100*unknown.flights/departures.length)+'%':'—'}</span></div>}
          {!destinations?.length&&(departures?.length===0?'0'+unit:missing)}
          {props.countryHref&&<a href={props.countryHref} className="k-country-more">{t('국가별 흐름','Destination trends','目的地趋势','国別の動き')} ({known.length}) <Icon name="right" size={16}/></a>}
        </div>}
        {sheet==='hours'&&<div className="k-results">
          <p className="k-hint">{dayText} · {scopeNames[scope]}</p>
          {profile?profile.counts.map((n,i)=><button className="k-option" key={i} onClick={()=>{setSelected(i);dialog.current?.close();document.querySelector('.departure-chart')?.scrollIntoView({block:'center'});}}><span>{range(i)}</span><b>{format(n)}{c.people}</b></button>):missing}</div>}
        {sheet==='date'&&<>
          <p className="k-note">{t('조회일을 바꿔도 면세환율은 최근 확인 기준입니다.','Duty-free rates always show the latest verified rate.','免税汇率始终显示最近确认的数据。','免税レートは常に直近の確認値です。')}</p>
          <input className="k-search-input" aria-label={titles.date} type="date" value={day} onChange={e=>{if(e.currentTarget.value){setSelected(undefined);props.onDate?.(e.currentTarget.value);dialog.current?.close();}}}/>
          <button className="k-option" onClick={()=>{props.onDate?.(null);setSelected(undefined);dialog.current?.close();}}>{t('오늘로 돌아가기','Today','回到今天','今日に戻る')}<Icon name="right"/></button>
        </>}
        {sheet==='settings'&&<>
          <button className="k-option" onClick={()=>setSheet('date')}>{titles.date}<b>{dayText}</b></button>
          <button className="k-option" onClick={brief}>{prepare}<Icon name="right"/></button>
          <button className="k-option" onClick={()=>setSheet('info')}>{titles.info}<Icon name="right"/></button>
          <button className="k-option" onClick={languageAndInstall}>{t('언어 및 앱 설치','Language and install','语言及安装','言語とインストール')}<Icon name="right"/></button>
        </>}
        {sheet==='info'&&<>
          <p className="k-note">{airport} · {day} · {scopeNames[scope]}</p>
          {asOf&&<p className="k-note">{t('자료 기준','As of','更新时间','更新基準')} · {asOf} KST</p>}
          <p className="k-note">{forecastLabel} · {c.excludes}<br/>{retrieved?retrieved+' KST · '+c.collected:missing}</p>
          <p className="k-note">{t('운항 기록','Flight records','航班记录','運航記録')} · {stamp(props.flightDate)??'—'} KST</p>
          <a className="k-option" href={forecastHref}>{titles.hours}<Icon name="right"/></a>
        </>}
      </>}
    </dialog>
  </>;
}
