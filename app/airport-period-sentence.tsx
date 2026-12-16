import {airportComparisonSentence} from '../lib/airport-comparison-sentence';
import type {RangeChange} from '../lib/period-comparison';
import type {Lang} from './retailpulse-data';
export function AirportPeriodSentence({current,change,kind,days,lang}:{current:number;change:RangeChange;kind:'people'|'flights';days:7|28;lang:Lang}){
 const copy=airportComparisonSentence(current,change,kind,days,lang);
 if(lang==='ko'&&copy?.delta){
  const date=change.baselineAt.slice(5,10).replace('-','/');
  const unit=kind==='people'?'명':'편';
  const baseline=change.baselineMin===change.baselineMax?change.baselineMin:undefined;
  const fmt=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:1})+unit;
  return <p className="airport-comparison-sentence kt-difference" data-kind={kind} data-days={days}>
   <span>{days===7?'지난주':'4주 전'} <time dateTime={change.baselineAt.slice(0,10)}>{date}</time></span>
   <small>{baseline!==undefined?fmt(baseline):'—'} → {fmt(current)}</small>
   <strong data-direction={change.minPercent>0?'up':change.minPercent<0?'down':'same'} aria-label={copy.delta}>
    {copy.delta.replace(/ (증가|감소).*$/,'')}
   </strong>
  </p>;
 }
 if(copy?.delta)return <p className="airport-comparison-sentence kt-difference" data-kind={kind} data-days={days}>
  <span>{days===7?'지난주':'4주 전'} · {copy.metric}</span>{" "}
  <strong data-direction={change.minPercent>0?'up':change.minPercent<0?'down':'same'}>{copy.delta}</strong>
  <small>{copy.basis}</small>
 </p>;
 return copy?<p className="airport-comparison-sentence" data-kind={kind} data-days={days}>{copy.sentence}<small>{copy.basis}</small></p>:null;
}
