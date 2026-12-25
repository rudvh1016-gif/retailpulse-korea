import {useIPhoneClient} from './use-iphone-client';
import {shiftKstDay} from '../lib/kst';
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
 const iphone=useIPhoneClient();
 const people=iphone?null:glanceWeekChange(c.referenceSum,c.day,c.weekReference,c.scope,'people');
 const flights=c.interruptedFlights?null:glanceWeekChange(c.flights,c.day,c.weekReference,c.scope,'flights');
 const monthly=iphone?null:passengerReferenceDailyChange(c.referenceSum,c.day,c.passengerBaseline);
 const held=c.interruptedFlights;
 const weekBase=c.weekReference?.day===c.day&&c.weekReference.previousDay===shiftKstDay(c.day,-7)?c.weekReference.flights?.[c.scope]:null;
 const basis=(n:number|null|undefined)=>n!=null&&Number.isFinite(n)&&n>=0?<span style={{whiteSpace:'nowrap'}}>기준 {number.format(n)}편</span>:'확인 중';
 const flightMonth=c.flightBaseline?.previous?c.flightBaseline:null;
 const partial=monthly?.observedDaysOnly||!!(flightMonth&&flightMonth.days!==new Date(Date.UTC(Number(c.day.slice(0,4)),Number(c.day.slice(5,7))-1,0)).getUTCDate());
 const rate=(v:{percent:number|null}|null)=>v?.percent==null?'—':<span data-direction={v.percent>0?'up':v.percent<0?'down':'same'}>{delta(v.percent)}%</span>;
 return <div className="kt-hero-comparison">
  <table aria-label="지난주와 전월 대비 증감">
   <thead><tr><th scope="col">비교 기준</th>{!iphone&&<th scope="col">환승 포함 {c.referenceSum===null?'—':c.referenceSum.toLocaleString('ko')+'명'}</th>}<th scope="col">출발편</th></tr></thead>
   <tbody>
    <tr><th scope="row">지난주 같은 요일</th>{!iphone&&<td>{change(people,'명')}</td>}<td>{held?basis(weekBase):change(flights,'편')}</td></tr>
    <tr><th scope="row">{partial?'전월 수집일 평균':'전월 일평균'}</th>{!iphone&&<td>{change(monthly,'명')}</td>}<td>{held?basis(held.referenceMean):change(flightMonth,'편')}</td></tr>
   </tbody>
  </table>
  {held&&<p role="status">출발편 갱신 중 · 비교 기준만 표시</p>}
  {c.retainedFlightAt&&<p role="status">출발편 갱신 지연 · <span style={{whiteSpace:'nowrap'}}>{c.retainedFlightAt} KST 기준</span></p>}
  {!iphone&&c.tomorrowTransferStatus&&<p data-testid="tomorrow-transfer-status" role="status">{c.tomorrowTransferStatus==='scheduled'?'내일 환승객 예고는 오늘 17시 공식 갱신 예정':<>내일 환승객 자료 아직 수집되지 않음 · <a href="https://www.airport.kr/ap_ko/883/subview.do">공항 원문 보기</a></>}</p>}
  <details className="kt-compare-evidence" id="kt-compare-evidence">
    <summary>기준일과 계산 내역</summary>
    <table className="kt-rates" aria-label="증감률">
     <thead><tr><th scope="col">증감률</th>{!iphone&&<th scope="col">환승 포함</th>}<th scope="col">출발편</th></tr></thead>
     <tbody>
      <tr><th scope="row">지난주 같은 요일</th>{!iphone&&<td>{rate(people)}</td>}<td>{rate(flights)}</td></tr>
      <tr><th scope="row">{partial?'전월 수집일 평균':'전월 일평균'}</th>{!iphone&&<td>{rate(monthly)}</td>}<td>{rate(flightMonth)}</td></tr>
     </tbody>
    </table>
    <div className="airport-focus-shell">{children}</div>
  </details>
 </div>;
}
