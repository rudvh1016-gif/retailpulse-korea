import {historicalDepartures} from '../lib/departure-handoff';
import type {ReactNode} from 'react';
import {formatCountChange,spokenRateText} from '../lib/change-rate';
import type {GlanceOverviewContext} from './airport-glance-preview';
import {glanceWeekChange} from '../lib/glance-week-comparison';
import {passengerReferenceDailyChange} from '../lib/passenger-reference-comparison';

const number=new Intl.NumberFormat('ko',{maximumFractionDigits:1});
const delta=(value:number)=>formatCountChange(value,number.format);
function change(value:{delta:number;percent:number|null}|null,unit:string){
 if(!value)return <span aria-label="비교 자료 없음">—</span>;
 const amount=delta(value.delta)+unit;
 const rate=value.percent===null?'':' ('+delta(value.percent)+'%)';
 return <span role="img" aria-label={spokenRateText(amount+rate,'ko')} data-direction={value.delta>0?'up':value.delta<0?'down':'same'}>
    {amount}
 </span>;
}

/** Both passenger series include transfers. The large departures figure above does not. */
export function HeroComparisons({context:c,children}:{context:GlanceOverviewContext;children:ReactNode}){
 const people=glanceWeekChange(c.referenceSum,c.day,c.weekReference,c.scope,'people');
 const flights=c.interruptedFlights?null:glanceWeekChange(c.flights,c.day,c.weekReference,c.scope,'flights');
 const monthly=passengerReferenceDailyChange(c.referenceSum,c.day,c.passengerBaseline);
 const flightMonth=c.flightBaseline?.previous?c.flightBaseline:null;
 const held=c.interruptedFlights?.retrievedAt!=null;
 const historical=(n:number|null|undefined)=>n!=null&&Number.isFinite(n)&&n>=0?number.format(n)+'편':'—';
 const partial=(held&&c.interruptedFlights?.previousPartial)||monthly?.observedDaysOnly||!!(flightMonth&&flightMonth.days!==new Date(Date.UTC(Number(c.day.slice(0,4)),Number(c.day.slice(5,7))-1,0)).getUTCDate());
 const rate=(v:{percent:number|null}|null)=>v?.percent==null?'—':<span data-direction={v.percent>0?'up':v.percent<0?'down':'same'}>{delta(v.percent)}%</span>;
 return <div className="kt-hero-comparison">
  <table aria-label={held?'환승 포함 증감과 과거 출발편 수':'지난주와 전월 대비 증감'}>
   <thead><tr><th scope="col">비교 기준</th><th scope="col">환승 포함 {c.referenceSum===null?'—':c.referenceSum.toLocaleString('ko')+'명'}</th><th scope="col">{held?'당시 출발편':'출발편'}</th></tr></thead>
   <tbody>
    <tr><th scope="row">지난주 같은 요일</th><td>{change(people,'명')}</td><td>{held?historical(historicalDepartures(c.weekReference,c.day,c.scope)):change(flights,'편')}</td></tr>
    <tr><th scope="row">{partial?'전월 수집일 평균':'전월 일평균'}</th><td>{change(monthly,'명')}</td><td>{held?historical(c.interruptedFlights?.previousMean):change(flightMonth,'편')}</td></tr>
   </tbody>
  </table>
  {held&&<p className="kt-departure-basis" role="status">공식 사전 일정 기준 · 당일 자료 확인 후 증감 표시</p>}
  {c.tomorrowTransferStatus&&<p data-testid="tomorrow-transfer-status" role="status">{c.tomorrowTransferStatus==='scheduled'?'내일 환승객 예고는 오늘 17시 공식 갱신 예정':<>내일 환승객 자료 아직 수집되지 않음 · <a href="https://www.airport.kr/ap_ko/883/subview.do">공항 원문 보기</a></>}</p>}
  <details className="kt-compare-evidence" id="kt-compare-evidence">
    <summary>기준일과 계산 내역</summary>
    <table className="kt-rates" aria-label="증감률">
     <thead><tr><th scope="col">증감률</th><th scope="col">환승 포함</th><th scope="col">출발편</th></tr></thead>
     <tbody>
      <tr><th scope="row">지난주 같은 요일</th><td>{rate(people)}</td><td>{rate(flights)}</td></tr>
      <tr><th scope="row">{partial?'전월 수집일 평균':'전월 일평균'}</th><td>{rate(monthly)}</td><td>{rate(flightMonth)}</td></tr>
     </tbody>
    </table>
    <div className="airport-focus-shell">{children}</div>
  </details>
 </div>;
}
