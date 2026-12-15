import type {AirportFlightMonth} from './airport-monthly-flights';
import type {RateLang} from './change-rate';
import {classifyComparisonBasis,comparisonBasisLabel} from './comparison-basis';

const locales={ko:'ko-KR',en:'en-US',zh:'zh-CN',ja:'ja-JP'};
const t=(lang:RateLang,ko:string,en:string,zh:string,ja:string)=>({ko,en,zh,ja})[lang];

/** Calendar labels only: the prepared counts and their denominators stay unchanged. */
export function airportMonthLabel(month:string,lang:RateLang){
 return new Intl.DateTimeFormat(locales[lang],{month:lang==='en'?'short':'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z'));
}

function flightCoverage(data:AirportFlightMonth|undefined,month:string){
 return {month,includedDays:data?.includedDays??[],through:data?.through,
  excludedDays:data?.excludedDays.map(row=>row.day),expectedDays:data?.eligibleDays,provenance:'collected' as const};
}

/** A close here describes a complete calendar of collected flights, never certified passenger totals. */
export function airportRankingPeriod(data:AirportFlightMonth|undefined,month:string,lang:RateLang){
 const {kind,days,cutoff}=classifyComparisonBasis(flightCoverage(data,month));
 const name=airportMonthLabel(month,lang);
 if(kind==='unavailable')return {label:name+t(lang,' 자료 없음',' unavailable',' 无数据',' データなし'),coverage:''};
 const unit=t(lang,'일',days===1?' day':' days','天','日');
 if(kind==='full-collected')return {label:name+t(lang,' 마감',' full month',' 全月',' 全月'),coverage:days+unit};
 if(kind==='mtd'&&cutoff){
  const end=Number(month.slice(5))+'/'+Number(cutoff.slice(8));
  return {label:end+' MTD',coverage:days+unit};
 }
 const count=data?.eligibleDays&&data.eligibleDays>days?days+'/'+data.eligibleDays:String(days);
 return {label:name+t(lang,' 일부',' partial',' 部分',' 一部'),coverage:count+unit};
}

export function airportMonthPeriodLabel(data:AirportFlightMonth|undefined,month:string,lang:RateLang){
 const label=comparisonBasisLabel(flightCoverage(data,month),lang);
 const coverage=data?.includedDays.length&&data.includedDays.length!==data.eligibleDays
  ?` (${data.includedDays.length}/${data.eligibleDays}${t(lang,'일',' days','天','日')})`:'';
 return label+coverage;
}

export function airportMonthComparisonBasis(current:AirportFlightMonth,previous:AirportFlightMonth|undefined,previousMonth:string,lang:RateLang){
 return `${airportMonthPeriodLabel(previous,previousMonth,lang)} / ${airportMonthPeriodLabel(current,current.month,lang)}`;
}
