'use client';
import {displayDate} from '../lib/display-date';
import { useEffect, useState } from 'react';
import {createPortal} from 'react-dom';
import {kstNowIsoOf} from '../lib/kst';
import type { Lang } from './retailpulse-data';
import { activeDutyFreeVendors, DUTY_FREE_CACHE_KEY, dutyFreeDatedPresentation, dutyFreeReadDelay, dutyFreeRetryAfter, dutyFreeSources, kstExchangeDate, mergeDutyFreeSnapshot, nextKstExchangeMidnight, validDutyFreeSnapshot, type DutyFreeExchangeSnapshot } from '../lib/duty-free-exchange';
import './airport-duty-free-exchange.css';
import type { AirportTravelSnapshot } from '../lib/airport-travel-snapshot';
import {GlanceIcon} from './glance-icons';
import { DutyFreeMonthlyTrend } from './duty-free-monthly-trend';

const copy = {
  ko: {unread:'확인 전',loadFailure:'조회 실패',collectionFailure:'수집 실패',blocked:'수집 차단',applies:'기준일',title:'면세환율',collapse:'환율 접기',today:'오늘 참고 환율',pending:'오늘 환율 확인 중',checked:'확인',published:'고시일',bank:'한국수출입은행',basis:'코리테일이 전날까지 마지막으로 고시된 서울외국환중개 매매기준율로 계산한 참고값입니다. 실제 결제 금액은 매장에 따라 다를 수 있습니다.',missing:'확인된 환율 없음',failed:'새 환율을 가져오지 못했어요',attempt:'수집 시도',nextAttempt:'다음 수집 가능',readUnavailable:'환율을 불러오지 못했어요',readFailed:'새 환율을 불러오지 못해 마지막으로 확인한 환율을 보여드려요. 공식 안내를 다시 확인해 주세요.',},
  en: {unread:'Not yet verified',loadFailure:'Read failed',collectionFailure:'Collection failed',blocked:'Collection blocked',applies:'Rate date',title:'Duty-free exchange',collapse:'Collapse rates',today:'Today’s estimated rate',pending:'Checking today’s rate',checked:'Checked',published:'Published',bank:'Export-Import Bank of Korea',basis:'KORETAIL uses the last Seoul Money Brokerage USD base rate published before each day to calculate its estimate. Your checkout amount may differ.',missing:'No verified rate',failed:'We couldn’t collect the latest rate',attempt:'Attempt',nextAttempt:'Next eligible collection',readUnavailable:'We couldn’t load the rate',readFailed:'We couldn’t refresh the rates, so we’re showing the last verified rates. Please check the official source before using them.',},
  zh: {unread:'待确认',loadFailure:'读取失败',collectionFailure:'采集失败',blocked:'采集受阻',applies:'参考日期',title:'免税汇率',collapse:'收起汇率',today:'今日参考汇率',pending:'正在确认今日汇率',checked:'确认',published:'公布日',bank:'韩国进出口银行',basis:'KORETAIL 采用首尔外汇经纪公司在参考日期前最后公布的美元买卖基准汇率计算参考值。实际结算金额可能有所不同。',missing:'暂无确认汇率',failed:'未能获取最新汇率',attempt:'采集时间',nextAttempt:'下次可采集时间',readUnavailable:'未能加载汇率',readFailed:'未能更新汇率，现显示上次确认的汇率。使用前请再次查看官方说明。',},
  ja: {unread:'確認前',loadFailure:'読込失敗',collectionFailure:'収集失敗',blocked:'収集が遮断',applies:'対象日',title:'免税レート',collapse:'レートを閉じる',today:'本日の参考レート',pending:'今日のレートを確認中',checked:'確認',published:'公示日',bank:'韓国輸出入銀行',basis:'KORETAILが対象日の前日までに公示されたソウル外国為替仲介の最新の米ドル売買基準率から算出した参考値です。実際の決済額とは異なる場合があります。',missing:'確認済みレートなし',failed:'最新のレートを取得できませんでした',attempt:'収集時刻',nextAttempt:'次回収集可能時刻',readUnavailable:'レートを読み込めませんでした',readFailed:'更新できなかったため、最後に確認したレートを表示しています。ご利用前に公式案内をご確認ください。',},
} as const;
const locales={ko:'ko-KR',en:'en-US',zh:'zh-CN',ja:'ja-JP'} as const;

/** Show only evidence whose service date is the current KST date. */
export function DutyFreeDayRates({snapshot,now,readFailed,lang,verified}:{snapshot:DutyFreeExchangeSnapshot|null;now:number|null;readFailed:boolean;lang:Lang;verified?:AirportTravelSnapshot['rate']}){
 const words=copy[lang],today=now===null?null:kstExchangeDate(now);
 const latest=now===null||snapshot?.collectionMode!=='AUTOMATED'?undefined:dutyFreeDatedPresentation(snapshot,now).find(item=>item.current);
 const row=verified?.publicationDateKst&&verified.day===today
  ? {krwPerUnit:verified.value,verifiedAt:verified.checkedAt,publicationDateKst:verified.publicationDateKst}
  : latest;
 const status=snapshot?.sources.find(source=>source.vendor==='koreaexim')?.lastAttemptStatus;
 const missing=readFailed?words.loadFailure:status==='ERROR'?words.collectionFailure:status==='BLOCKED'?words.blocked:!status||status==='NEVER'||status==='RUNNING'?words.unread:words.missing;
 const number=new Intl.NumberFormat(locales[lang],{minimumFractionDigits:2,maximumFractionDigits:2});
 const clock=new Intl.DateTimeFormat(locales[lang],{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 return <div className="duty-free-today" data-rate-day="today" data-rate-date={today??undefined} data-state={row?'VERIFIED':readFailed?'READ_FAILED':status??'UNREAD'}>
  <div className="duty-free-today-heading"><strong>{words.today}</strong>{today&&<time dateTime={today}>{displayDate(today)}</time>}</div>
  <p className="duty-free-today-value">{row?<><span>1 USD = </span><strong>{number.format(row.krwPerUnit)}{lang==='ko'?'원':' KRW'}</strong></>:<strong>{missing}</strong>}</p>
  {row?.publicationDateKst&&<p className="prep-note duty-free-publication">{words.published} <time dateTime={row.publicationDateKst}>{displayDate(row.publicationDateKst)}</time></p>}
  {row&&<p className="prep-note duty-free-day-basis">{words.checked} <time dateTime={row.verifiedAt}>{clock.format(new Date(row.verifiedAt))} KST</time></p>}
 </div>;
}

// The header portal remounts across tabs. A recent verified response can be
// reused in this document only. Never trust the age of a localStorage entry.
let recentRate:{at:number;value:DutyFreeExchangeSnapshot}|undefined;
// The header always follows the current KST day, independently of the airport date filter.
export function AirportDutyFreeExchange({lang,initialRate,initialAt,slot}:{lang:Lang;slot?:HTMLDivElement|null;date:string|null;initialRate?:AirportTravelSnapshot['rate'];initialAt?:number}) {
  const [now,setNow]=useState<number|null>(initialAt??null);
  const [snapshot,setSnapshot]=useState<DutyFreeExchangeSnapshot|null>(null);
  const [readFailed,setReadFailed]=useState(false);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>,rollover:ReturnType<typeof setTimeout>;
    let disposed=false,inFlight=false,lastRequestAt=0,readRetryAt=0,failures=0,midnightReads=0,missingReads=0,readDay=kstExchangeDate(Date.now());
    let retained:DutyFreeExchangeSnapshot|null=null,controller:AbortController|null=null;
    const at=Date.now();
    try {
      const raw=localStorage.getItem(DUTY_FREE_CACHE_KEY);
      const cached=raw&&raw.length<=16_384?JSON.parse(raw):null;
      if(validDutyFreeSnapshot(cached)) {
        retained=mergeDutyFreeSnapshot(null,cached,at);queueMicrotask(()=>{if(!disposed)setSnapshot(retained);});
      }
    }catch{/* Private browsing or corrupt cache cannot prevent the stored API read. */}
    const warm=recentRate&&at>=recentRate.at&&at-recentRate.at<60_000&&kstExchangeDate(recentRate.at)===readDay?recentRate:null;
    if(warm){
      retained=mergeDutyFreeSnapshot(retained,warm.value,at);
      lastRequestAt=warm.at;
      queueMicrotask(()=>{if(!disposed){setNow(at);setSnapshot(retained)}});
    }
    const hasToday=()=>dutyFreeDatedPresentation(retained,Date.now()).some(row=>row.current);
    const schedule=()=>{
      clearTimeout(timer);
      if(disposed||document.visibilityState!=='visible')return;
      const current=Date.now();
      timer=setTimeout(()=>void refresh(true),Math.min(Math.max(readRetryAt-current,dutyFreeReadDelay(current,hasToday(),failures,midnightReads,missingReads,retained?.sources[0]?.lastAttemptStatus!=='BLOCKED')),nextKstExchangeMidnight(current)-current+50));
    };
    const armRollover=()=>{
      clearTimeout(rollover);
      if(disposed)return;
      rollover=setTimeout(()=>{
        setNow(Date.now());midnightReads=0;missingReads=0;readDay=kstExchangeDate(Date.now());
        armRollover();void refresh(true);
      },nextKstExchangeMidnight(Date.now())-Date.now()+50);
    };
    const refresh=async(force=false)=>{
      const current=Date.now();if(disposed)return;setNow(current);
      const day=kstExchangeDate(current),dayChanged=kstExchangeDate(lastRequestAt)!==day;
      if(readDay!==day){midnightReads=0;missingReads=0;readDay=day;}
      if(document.visibilityState!=='visible'||inFlight||current<readRetryAt||(!force&&!dayChanged&&current-lastRequestAt<5*60_000)){schedule();return;}
      if(!hasToday()||failures>0)midnightReads++;
      lastRequestAt=current;inFlight=true;
      const requestController=new AbortController();controller=requestController;
      const timeout=setTimeout(()=>requestController.abort(),12_000);
      try {
        const response=await fetch('/api/live/duty-free-exchange',{signal:requestController.signal});
        if(!response.ok){
          readRetryAt=Math.max(Date.parse(dutyFreeRetryAfter(response.headers.get('retry-after'),Date.now())??'')||0,
            response.status===403||response.status===429?Date.now()+15*60_000:0);
          throw new Error('rate_read_failed');
        }
        const data:unknown=await response.json();
        if(!validDutyFreeSnapshot(data))throw new Error('rate_shape_invalid');
        const sources=data.sources.filter(source=>activeDutyFreeVendors.some(vendor=>vendor===source.vendor));
        if(sources.length!==activeDutyFreeVendors.length||sources.some(source=>source.errorCode==='STORAGE_UNAVAILABLE'))throw new Error('rate_storage_unavailable');
        retained=mergeDutyFreeSnapshot(retained,{...data,sources},Date.now());failures=0;readRetryAt=0;
        missingReads=hasToday()?0:missingReads+1;
        if(!disposed) {
          recentRate=hasToday()&&sources.every(source=>source.lastAttemptStatus==='SUCCESS')?{at:current,value:retained}:undefined;
          setSnapshot(retained);setReadFailed(false);
          try{localStorage.setItem(DUTY_FREE_CACHE_KEY,JSON.stringify(retained));}catch{/* Retain in memory if persistence is unavailable. */}
        }
      }catch{failures++;if(!disposed)setReadFailed(true);}
      finally{clearTimeout(timeout);inFlight=false;if(!disposed)setNow(Date.now());schedule();}
    };
    armRollover();
    // The home header moves into its portal on mount. Skip the discarded mount.
    void Promise.resolve().then(()=>{
      if(disposed)return;
      if(warm&&hasToday()){
        timer=setTimeout(()=>void refresh(true),Math.max(0,warm.at+dutyFreeReadDelay(at,true,0,0)-Date.now()));
      }else void refresh(true);
    });
    const focused=()=>void refresh();
    const online=()=>{if(failures||!hasToday())void refresh(true);};
    const visible=()=>{if(document.visibilityState==='visible')void refresh();else clearTimeout(timer);};
    window.addEventListener('online',online);window.addEventListener('focus',focused);document.addEventListener('visibilitychange',visible);
    return()=>{disposed=true;clearTimeout(timer);clearTimeout(rollover);controller?.abort();window.removeEventListener('online',online);window.removeEventListener('focus',focused);document.removeEventListener('visibilitychange',visible);};
  },[]);
  const rows=now===null?[]:dutyFreeDatedPresentation(snapshot,now);
  const stored=rows.filter(row=>now!==null&&row.serviceDateKst<=kstExchangeDate(now)!).at(-1);
  const verified=stored?.publicationDateKst&&(!initialRate?.publicationDateKst||stored.serviceDateKst>initialRate.day||(stored.serviceDateKst===initialRate.day&&Date.parse(stored.verifiedAt)>=Date.parse(initialRate.checkedAt)))
    ? {day:stored.serviceDateKst,value:stored.krwPerUnit,checkedAt:stored.verifiedAt,publicationDateKst:stored.publicationDateKst}
    : initialRate?.publicationDateKst ? initialRate : undefined;
  const today=now===null?null:kstExchangeDate(now);
  const verifiedToday=verified?.day===today?verified:undefined;
  const previous=verified&&today&&verified.day<today?verified:undefined;
  const previousLabel={ko:'지난 확인 환율',en:'Last verified rate',zh:'上次确认的汇率',ja:'前回確認レート'}[lang];
  const words=copy[lang],source=snapshot?.sources.find(row=>row.vendor==='koreaexim');
  const number=new Intl.NumberFormat(locales[lang],{minimumFractionDigits:2,maximumFractionDigits:2});
  const clock=new Intl.DateTimeFormat(locales[lang],{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const rate=(value:number)=><>1 USD <span className="duty-free-rate-equals">=</span> <span className="duty-free-rate-value">{number.format(value)}{lang==='ko'?'원':' KRW'}</span></>;
  // The home header is independent of the day selected for flight forecasts.
  // A past rate is accompanied by both its effective date and verification time.
  const displayed=verifiedToday??(slot?previous:undefined);
  const checked=displayed?kstNowIsoOf(displayed.checkedAt):null;
  const panel=<aside className="airport-duty-free-exchange" data-testid="airport-duty-free-exchange" data-state={verifiedToday?'VERIFIED_TODAY':'TODAY_PENDING'} data-collection-status={source?.lastAttemptStatus??'UNREAD'} aria-label={words.title}>
    <details className="duty-free-rate-sources" onKeyDown={event=>{if(event.key==='Escape'&&event.currentTarget.open){event.stopPropagation();event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}}}>
      <summary data-disclosure-mixed>
        <span className="duty-free-rate-line" aria-live="polite">
          <strong data-disclosure-title>
            <span className="duty-free-trigger-closed">{slot&&previous?previousLabel:words.title}</span><span className="duty-free-trigger-open">{words.collapse}</span>
          </strong>
          {(slot||lang==='ko')&&displayed&&checked&&<span className="k-rate-time">
            {previous&&<span>{words.applies} <time dateTime={previous.day}>{displayDate(previous.day)}</time> · </span>}
            <time dateTime={displayed.checkedAt}>{displayDate(checked.slice(previous?(previous.day===checked.slice(0,10)?11:0):5,16).replace('T',' '))} KST</time> {words.checked}
          </span>}
          {displayed?<span className="duty-free-rate" data-testid={verifiedToday?'duty-free-rate':'previous-duty-free-rate'}>{rate(displayed.value)}</span>
          :<span className="prep-note">{readFailed?words.readUnavailable:source?.lastAttemptStatus==='ERROR'||source?.lastAttemptStatus==='BLOCKED'?words.failed:words.pending}</span>}
        </span>
      </summary>
      <div className="duty-free-rate-detail">
        <div className="duty-free-panel-heading"><strong>{words.title}</strong><button type="button" className="duty-free-close" aria-label={words.collapse} onClick={event=>{const details=event.currentTarget.closest('details');if(details){details.open=false;details.querySelector('summary')?.focus();}}}><GlanceIcon name="close" size={18}/></button></div>
        <DutyFreeDayRates snapshot={snapshot} now={now} readFailed={readFailed} lang={lang} verified={verifiedToday}/>
        {readFailed&&<p className="prep-note" role="status">{verified?words.readFailed:words.readUnavailable}</p>}
        {(source?.lastAttemptStatus==='ERROR'||source?.lastAttemptStatus==='BLOCKED')&&<p className="prep-note">{words.failed}{source.lastAttemptAt&&Number.isFinite(Date.parse(source.lastAttemptAt))&&<> · {words.attempt} <time dateTime={source.lastAttemptAt}>{clock.format(new Date(source.lastAttemptAt))} KST</time></>}</p>}
        {(source?.lastAttemptStatus==='ERROR'||source?.lastAttemptStatus==='BLOCKED')&&source.nextAttemptAt&&Number.isFinite(Date.parse(source.nextAttemptAt))&&<p className="prep-note">{words.nextAttempt} <time dateTime={source.nextAttemptAt}>{clock.format(new Date(source.nextAttemptAt))} KST</time></p>}
        {previous&&<p className="prep-note" data-rate-day="previous"><strong>{previousLabel} · {rate(previous.value)}</strong> · {words.applies} <time dateTime={previous.day}>{displayDate(previous.day)}</time> · {words.published} <time dateTime={previous.publicationDateKst}>{displayDate(previous.publicationDateKst)}</time> · {words.checked} <time dateTime={previous.checkedAt}>{clock.format(new Date(previous.checkedAt))} KST</time></p>}
        <DutyFreeMonthlyTrend lang={lang}/>
        <p className="prep-note duty-free-origin"><a href={dutyFreeSources.koreaexim} target="_blank" rel="noopener noreferrer">{words.bank}</a><span>{words.basis}</span></p>
      </div>
    </details>
  </aside>;
  return slot ? createPortal(panel,slot) : lang==='ko'?<div className="k-exchange">{panel}</div>:panel;
}
