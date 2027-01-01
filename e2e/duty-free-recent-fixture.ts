import {dutyFreeSources,shiftExchangeDate} from '../lib/duty-free-exchange';
export function bankFxObservation(serviceDateKst:string,krwPerUnit:number,verifiedAt:string,publicationDateKst=shiftExchangeDate(serviceDateKst,-1)!){
 return {vendor:'koreaexim',serviceDateKst,currency:'USD',krwPerUnit,verifiedAt,sourceUrl:dutyFreeSources.koreaexim,scope:'DUTY_FREE_REFERENCE',dateEvidence:'PREVIOUS_PUBLICATION',publicationDateKst,verified:true} as const;
}
const rate=bankFxObservation('2026-10-08',1343.4,'2026-10-08T02:49:39.401Z');
export const testBankSnapshot={mode:'duty-free-exchange',collectionMode:'AUTOMATED',generatedAt:'2026-10-08T03:00:00Z',todayKst:rate.serviceDateKst,
 sources:[{vendor:rate.vendor,observation:rate,lastAttemptAt:rate.verifiedAt,lastAttemptStatus:'SUCCESS',errorCode:null,nextAttemptAt:null}]};
export function recentFxFixture(end='2026-10-21',rates:(number|null)[]=[1400.25,1401.12,null,1402.34,1403.56,1404.78,1332.1],archiveDays=0){
 const days=rates.map((krwPerUsd,i)=>{
  const date=shiftExchangeDate(end,i-6)!;
  if(krwPerUsd===null)return {date,krwPerUsd,verifiedAt:null,dateEvidence:null};
  const verifiedAt=`${date}T01:00:00Z`;
  if(i<archiveDays)return {date,krwPerUsd,verifiedAt,vendor:archiveDays===7?undefined:'shilla',dateEvidence:'CURRENT_WIDGET'};
  return {date,krwPerUsd,verifiedAt,vendor:'koreaexim',dateEvidence:'PREVIOUS_PUBLICATION',publicationDateKst:shiftExchangeDate(date,-1)!};
 });
 const source=archiveDays===7?{vendor:'shilla',scope:'INTERNET_SHOP',sourceUrl:dutyFreeSources.shilla}
  :archiveDays?{vendor:'mixed',scope:'MIXED',sourceUrl:null}:{vendor:'koreaexim',scope:'DUTY_FREE_REFERENCE',sourceUrl:dutyFreeSources.koreaexim};
 return {...source,currency:'USD',asOfDateKst:end,generatedAt:`${end}T02:00:00Z`,start:days[0].date,end,expectedDays:7,observedDays:days.filter(d=>d.krwPerUsd!==null).length,missingDates:days.filter(d=>d.krwPerUsd===null).map(d=>d.date),fullDayApplicabilityVerified:false,days};
}
