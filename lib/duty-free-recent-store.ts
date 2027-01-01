import {dutyFreeSources,kstExchangeDate} from './duty-free-exchange';
import {dutyFreeHistorySource,recentDutyFreeDates,validDutyFreeHistoryDay,type DutyFreeRecent,type DutyFreeRecentDay} from './duty-free-recent';

// One indexed read. A bank observation replaces only that same service date, never an adjacent gap.
export const DUTY_FREE_HISTORY_SQL=`SELECT service_date_kst AS date,krw_per_unit AS rate,first_verified_at AS verifiedAt,
 date_evidence AS evidence,'shilla' AS vendor,NULL AS publicationDateKst
 FROM duty_free_exchange_daily WHERE vendor='shilla' AND service_date_kst BETWEEN ? AND ?
 AND currency='USD' AND scope='INTERNET_SHOP' AND source_url=?
 AND krw_per_unit>0 AND krw_per_unit<1e308 AND date_evidence IN ('CURRENT_WIDGET','EXPLICIT_SOURCE_DATE')
 AND NOT EXISTS (SELECT 1 FROM duty_free_exim_daily WHERE service_date_kst=duty_free_exchange_daily.service_date_kst)
 UNION ALL
 SELECT service_date_kst,krw_per_unit,first_verified_at,'PREVIOUS_PUBLICATION','koreaexim',publication_date_kst
 FROM duty_free_exim_daily WHERE service_date_kst BETWEEN ? AND ?
 ORDER BY date`;
export const DUTY_FREE_RECENT_SQL=DUTY_FREE_HISTORY_SQL+' LIMIT 7';
type HistoryRow={date:string;rate:number;verifiedAt:string;evidence:NonNullable<DutyFreeRecentDay['dateEvidence']>;vendor:'shilla'|'koreaexim';publicationDateKst:string|null};
export async function readDutyFreeHistory(db:Pick<D1Database,'prepare'>,query:string,start:string,end:string,nowMs:number){
 const result=await db.prepare(query).bind(start,end,dutyFreeSources.shilla,start,end).all<HistoryRow>();
 if(!result.success||!Array.isArray(result.results))throw Error('D1_READ_FAILED');
 const seen=new Set<string>();
 return result.results.map(row=>{
  const day={date:row.date,vendor:row.vendor,krwPerUsd:row.rate,verifiedAt:row.verifiedAt,dateEvidence:row.evidence,
   ...(row.publicationDateKst===null?{}:{publicationDateKst:row.publicationDateKst})};
  if(day.date<start||day.date>end||seen.has(day.date)||!validDutyFreeHistoryDay(day,nowMs))throw Error('INVALID_OBSERVATION');
  seen.add(day.date);return day;
 });
}

/** Exactly seven current KST dates; a bounded existing-store read, never collection. */
export async function readDutyFreeRecent(db:Pick<D1Database,'prepare'>,now=new Date()):Promise<DutyFreeRecent>{
 const today=kstExchangeDate(now.getTime()),dates=today&&recentDutyFreeDates(today);if(!today||!dates)throw Error('INVALID_DATE');
 const rows=await readDutyFreeHistory(db,DUTY_FREE_RECENT_SQL,dates[0],dates[6],now.getTime());
 const records=new Map(rows.map(row=>[row.date,row]));
 const days=dates.map(date=>records.get(date)??{date,vendor:null,krwPerUsd:null,verifiedAt:null,dateEvidence:null});
 const missingDates=days.filter(row=>row.krwPerUsd===null).map(row=>row.date);
 const koreaexim=rows.filter(row=>row.vendor==='koreaexim').length;
 return {...dutyFreeHistorySource({koreaexim,shilla:rows.length-koreaexim}),currency:'USD',asOfDateKst:today,generatedAt:now.toISOString(),
  start:dates[0],end:dates[6],expectedDays:7,observedDays:rows.length,missingDates,fullDayApplicabilityVerified:false,days};
}
