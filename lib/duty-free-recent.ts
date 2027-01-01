import {dutyFreeSources,kstExchangeDate,shiftExchangeDate,verifiedDutyFreeObservation,type DutyFreeObservation} from './duty-free-exchange';

export type DutyFreeSourceDays={shilla:number;koreaexim:number};
const historySources={
 shilla:{vendor:'shilla',scope:'INTERNET_SHOP',sourceUrl:dutyFreeSources.shilla},
 koreaexim:{vendor:'koreaexim',scope:'DUTY_FREE_REFERENCE',sourceUrl:dutyFreeSources.koreaexim},
 mixed:{vendor:'mixed',scope:'MIXED',sourceUrl:null},
} as const;
export function dutyFreeHistorySource({shilla,koreaexim}:DutyFreeSourceDays){
 if(shilla&&koreaexim)return historySources.mixed;
 return shilla?historySources.shilla:historySources.koreaexim;
}
export type DutyFreeHistorySource=ReturnType<typeof dutyFreeHistorySource>;
export function validHistorySource(data:DutyFreeHistorySource,counts:DutyFreeSourceDays){
 // An empty cached response from before the switch can still name the old provider.
 const expected=!counts.shilla&&!counts.koreaexim&&data.vendor==='shilla'?historySources.shilla:dutyFreeHistorySource(counts);
 return data.vendor===expected.vendor&&data.scope===expected.scope&&data.sourceUrl===expected.sourceUrl;
}
export type DutyFreeRecentDay={
 date:string;krwPerUsd:number|null;verifiedAt:string|null;dateEvidence:NonNullable<DutyFreeObservation['dateEvidence']>|null;
 vendor?:keyof DutyFreeSourceDays|null;publicationDateKst?:string;
};
export type DutyFreeRecent=DutyFreeHistorySource&{currency:'USD';asOfDateKst:string;generatedAt:string;start:string;end:string;expectedDays:7;observedDays:number;missingDates:string[];fullDayApplicabilityVerified:false;days:DutyFreeRecentDay[]};
export function recentDutyFreeDates(today:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(today)||shiftExchangeDate(today,0)!==today)return null;return Array.from({length:7},(_,i)=>shiftExchangeDate(today,i-6)!);}

export function validDutyFreeHistoryDay(row:DutyFreeRecentDay,nowMs:number){
 const vendor=row.vendor;
 if(vendor!=='shilla'&&vendor!=='koreaexim')return false;
 if(vendor==='shilla'&&row.dateEvidence!=='CURRENT_WIDGET'&&row.dateEvidence!=='EXPLICIT_SOURCE_DATE')return false;
 if(typeof row.verifiedAt!=='string'||(vendor==='koreaexim'&&typeof row.publicationDateKst!=='string'))return false;
 return !!verifiedDutyFreeObservation({...historySources[vendor],currency:'USD',verified:true,
  serviceDateKst:row.date,krwPerUnit:row.krwPerUsd,verifiedAt:row.verifiedAt,
  dateEvidence:row.dateEvidence,publicationDateKst:row.publicationDateKst},nowMs);
}
export function validDutyFreeRecent(value:unknown):value is DutyFreeRecent{
 if(!value||typeof value!=='object')return false;
 const d=value as DutyFreeRecent;
 if(typeof d.asOfDateKst!=='string'||typeof d.generatedAt!=='string')return false;
 const dates=recentDutyFreeDates(d.asOfDateKst),nowMs=Date.parse(d.generatedAt);
 if(!dates||d.currency!=='USD'||d.expectedDays!==7||d.fullDayApplicabilityVerified!==false||kstExchangeDate(nowMs)!==d.asOfDateKst||d.start!==dates[0]||d.end!==dates[6]||!Array.isArray(d.days)||d.days.length!==7||!Array.isArray(d.missingDates))return false;
 const counts={koreaexim:0,shilla:0},missing:string[]=[];
 for(const [i,row] of d.days.entries()){
  if(!row||typeof row!=='object'||row.date!==dates[i])return false;
  if(row.krwPerUsd===null){
   if(row.verifiedAt!==null||row.dateEvidence!==null||row.vendor!=null||row.publicationDateKst!==undefined)return false;
   missing.push(row.date);continue;
  }
  // Only old Shilla-only payloads omitted the per-day provider.
  const vendor=row.vendor===undefined&&d.vendor==='shilla'?'shilla':row.vendor;
  if(!vendor||!validDutyFreeHistoryDay({...row,vendor},nowMs))return false;
  counts[vendor]++;
 }
 return validHistorySource(d,counts)&&d.observedDays===7-missing.length&&JSON.stringify(d.missingDates)===JSON.stringify(missing);
}
