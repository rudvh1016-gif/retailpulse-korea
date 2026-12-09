import snapshot from '../data/airport-focus-preview/calendar-context.json';
import {isValidKstDay} from './kst';

export interface KoreanHolidayMonth {
  month: string;
  days: Array<{date:string;name:string}>;
  retrievedAt: string|null;
  source?: 'KASA_ANNUAL'|'KASI_ARCHIVE';
  verifiedOn?: string;
}

const reviewed = new Map<string,{count:number;verifiedOn:string}>([
  ['2026',{count:22,verifiedOn:'2026-10-21'}],
  ['2027',{count:24,verifiedOn:'2026-10-21'}],
]);
const firstReviewedYear='2026';
const reviewedDays=snapshot.events.filter(row=>row.country==='KR'&&row.scope==='national'&&row.kind==='public_holiday'&&row.status==='verified');

export const RETIRED_KOREAN_HOLIDAY_SOURCE_ID='KASI_PUBLIC_HOLIDAYS';

export function isPublicCollectionSource(row:{sourceId:unknown}) {
  return row.sourceId!==RETIRED_KOREAN_HOLIDAY_SOURCE_ID;
}

/** The selected month and its immediate successor; empty means covered only
 * for a reviewed calendar. Older stored months keep their original provenance. */
export function koreanHolidayMonths(day:string, archive:ReadonlyArray<{month?:unknown;payload?:unknown;retrievedAt?:unknown}>):KoreanHolidayMonth[]{
  if(!isValidKstDay(day))return [];
  const month=day.slice(0,7);
  const next=new Date(Date.UTC(Number(day.slice(0,4)),Number(day.slice(5,7)),1)).toISOString().slice(0,7);
  return [month,next].flatMap((target):KoreanHolidayMonth[]=>{
    const year=target.slice(0,4);
    const annual=reviewed.get(year);
    if(annual){
      const dates=reviewedDays.filter(row=>row.start.startsWith(year+'-'));
      if(dates.length!==annual.count||new Set(dates.map(row=>row.start)).size!==annual.count)return [];
      return [{month:target,days:dates.filter(row=>row.start.startsWith(target+'-')).map(row=>({date:row.start,name:row.name})),retrievedAt:null,source:'KASA_ANNUAL',verifiedOn:annual.verifiedOn}];
    }
    if(year>=firstReviewedYear)return [];
    const old=archive.find(row=>row.month===target);
    if(!old||typeof old.retrievedAt!=='string'||!Number.isFinite(Date.parse(old.retrievedAt)))return [];
    try{
      const days=JSON.parse(String(old.payload));
      if(!Array.isArray(days)||!days.every(row=>row&&typeof row.date==='string'&&isValidKstDay(row.date)&&row.date.startsWith(target+'-')&&typeof row.name==='string'))return [];
      return [{month:target,days,retrievedAt:old.retrievedAt,source:'KASI_ARCHIVE'}];
    }catch{return [];}
  });
}
