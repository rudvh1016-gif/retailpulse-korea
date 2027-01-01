import archive from '../data/shilla-archive-observations.json';
import { kstExchangeDate, shiftExchangeDate } from './duty-free-exchange';
import { dutyFreeMonths, type ArchivedDutyFreeDay, type DutyFreeMonthly } from './duty-free-exchange-monthly';
import { dutyFreeHistorySource } from './duty-free-recent';
import { DUTY_FREE_HISTORY_SQL, readDutyFreeHistory } from './duty-free-recent-store';

export const DUTY_FREE_MONTHLY_SQL=DUTY_FREE_HISTORY_SQL+' LIMIT 184';

/** Finite reviewed archive supplement, never a live source or a D1 replacement. */
export async function readDutyFreeMonthly(db:Pick<D1Database,'prepare'>,now=new Date(),historical:readonly ArchivedDutyFreeDay[]=archive.observations):Promise<DutyFreeMonthly> {
  const months=dutyFreeMonths(now),today=kstExchangeDate(now.getTime())!,start=`${months[0]}-01`;
  // A failed read must not turn into an archive-only success.
  const rows=await readDutyFreeHistory(db,DUTY_FREE_MONTHLY_SQL,start,today,now.getTime());
  const byDate=new Map(rows.map(row=>[row.date,row.krwPerUsd]));
  const bankDays=rows.filter(row=>row.vendor==='koreaexim');
  const used:ArchivedDutyFreeDay[]=[],skippedLiveDates:string[]=[],seen=new Set<string>();
  for(const row of historical) {
    if(!shiftExchangeDate(row.observedDateKst,0)||!Number.isFinite(row.krwPerUsd)||row.krwPerUsd<=0||seen.has(row.observedDateKst))throw new Error('INVALID_ARCHIVE');
    seen.add(row.observedDateKst);
    if(row.observedDateKst<start||row.observedDateKst>today)continue;
    if(byDate.has(row.observedDateKst)){skippedLiveDates.push(row.observedDateKst);continue;}
    byDate.set(row.observedDateKst,row.krwPerUsd);used.push(row);
  }
  const source=dutyFreeHistorySource({koreaexim:bankDays.length,shilla:byDate.size-bankDays.length});
  return {...source,currency:'USD',asOfDateKst:today,generatedAt:now.toISOString(),
    archive:{kind:'ARCHIVED_OBSERVATION',verifiedAt:archive.verifiedAt,fullDayApplicabilityVerified:false,used,skippedLiveDates},
    months:months.map(month=>{
      const values=[...byDate].filter(([date])=>date.startsWith(`${month}-`)).map(([,rate])=>rate);
      const [year,m]=month.split('-').map(Number),calendarDays=new Date(Date.UTC(year,m,0)).getUTCDate();
      const koreaexim=bankDays.filter(row=>row.date.startsWith(month)).length;
      return {month,...(source.vendor!=='shilla'?{sourceDays:{koreaexim,shilla:values.length-koreaexim}}:{}),
        averageKrwPerUsd:values.length?values.reduce((a,b)=>a+b,0)/values.length:null,observedDays:values.length,calendarDays,inProgress:month===today.slice(0,7)};
    })};
}
