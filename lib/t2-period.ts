import {shiftKstDay,isValidKstDay} from './kst';

export type Period={start:string;before:string;launch:string;end:string};
export const firstDate='2026-11-01';
export const periodKey=(p:Period)=>[p.start,p.before,p.launch,p.end].join(',');
export function parsePeriod(raw:string,today:string){
 const dates=raw.split(',');
 if(dates.length!==4||!dates.every(isValidKstDay))return null;
 const [start,before,launch,end]=dates;
 if(start<firstDate||start>before||before>=launch||launch>end||end>=today)return null;
 if(before>shiftKstDay(start,61)||end>shiftKstDay(launch,61))return null;
 return {start,before,launch,end};
}
export function sameWeekdays(launch:string,end:string){
 if(!isValidKstDay(launch)||!isValidKstDay(end)||launch>end)return null;
 const days=1+(Date.parse(end)-Date.parse(launch))/86400000;
 const offset=-7*Math.ceil(days/7);
 return {start:shiftKstDay(launch,offset),before:shiftKstDay(end,offset),launch,end};
}
export function presets(today:string){
 const end=shiftKstDay(today,-1),launch=end.slice(0,7)+'-01',before=shiftKstDay(launch,-1);
 return {month:{start:before.slice(0,7)+'-01',before,launch,end},week:sameWeekdays(shiftKstDay(end,-6),end)!};
}
