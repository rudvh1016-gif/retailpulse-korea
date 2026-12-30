import {formatCountChange} from './change-rate';
import {shiftKstDay} from './kst';
import {nextFlightMonth, type AirportFlightMonth} from './airport-monthly-metrics';
import {bands, change, forecastLines, type Forecast, type CloseScope, type CloseDay} from './airport-close';
import {launchDay} from './t2-integration';
import {tracking} from './close-zones';
import type {Matrix} from './close-zones';
import destinations from '../config/airport-destinations.v1.json' with {type:'json'};

export type WindowData={total:number;days:number;area:number[];routes:Matrix};
export type IntegrationReply={period?:string;unverifiedGates?:number;day:string;windows:(WindowData|null)[];forecast:Forecast;cohort:string|null;asOf?:string};
export function integrationDates(today:string){
 const end=shiftKstDay(today,-1);
 if(!tracking(end))return null;
 const before=shiftKstDay(launchDay,-1);
 return {start:launchDay.slice(0,8)+'01',before,launch:launchDay,end};
}
const groups:Record<string,string>=destinations.groupOf;
const routes=[['CN','중국행'],['JP','일본행'],['US','미국행'],['EUROPE','유럽행'],['SEA','동남아행']] as const;
export const locations=['동편·중앙','서편·중앙'];
export function monthLabel(today:string,month:string){
 if(month===today.slice(0,7)){
  const end=closePair(today,month)?.[0];
  return end?Number(end.slice(5,7))+'월 '+Number(end.slice(-2))+'일 MTD':'확인 중';
 }
 const year=month.slice(0,4);
 return (year===today.slice(0,4)?'':year+'년 ')+Number(month.slice(5))+'월 마감';
}
export function passengerBreakdown(data:Forecast,scope:CloseScope,base:'prior'|'week',monthly=false,integration:boolean|'custom'=false){
 const [total,...intervals]=forecastLines(data,scope);
 function movement(now:number|null,before:number|null){
  const d=change(now,before);
  if(!monthly||d.value===null||before===null)return d;
  const n=Math.abs(d.value)<1e-8?0:d.value;
  const signed=formatCountChange(n,v=>Math.round(v).toLocaleString('ko-KR'),true);
  return {...d,value:n,signed,tone:n===0?'flat' as const:d.tone};
 }
 const rows=intervals.map((r,i)=>({
  ...r,delta:movement(r.now,r[base]),average:r.now===null?null:r.now/(bands[i+1]-bands[i]),
 }));
 const peak=total.now&&rows.every(r=>r.average!==null)
  ?rows.reduce((a,b)=>Number(a.average)>=Number(b.average)?a:b):null;
 const biggest=rows.every(r=>r.delta.value!==null)
  ?rows.reduce((a,b)=>Math.abs(Number(a.delta.value))>=Math.abs(Number(b.delta.value))?a:b):null;
 return {rows,total,peak,biggest,delta:movement(total.now,total[base]),monthly,integration};
}
export function closePair(today:string,month:string){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month+'-01'>=today)return null;
 const end=month===today.slice(0,7)?today:nextFlightMonth(month)+'-01';
 return [shiftKstDay(end,-1),shiftKstDay(month+'-01',-1)];
}
export function completeMonth(m:AirportFlightMonth|undefined,end:string):m is AirportFlightMonth{
 const size=Number(end.slice(-2));
 return !!m&&m.month===end.slice(0,7)&&m.from===m.month+'-01'&&m.through===end&&
 m.eligibleDays===size&&m.excludedDays?.length===0&&m.includedDays?.length===size&&
 m.includedDays.every((day,i)=>day===m.month+'-'+String(i+1).padStart(2,'0'));
}
function aggregate(scope:CloseScope,days:number,read:(k:'T1'|'T2')=>Omit<WindowData,'days'>|null){
 const sum:WindowData={total:0,days,area:[0,0],routes:{}};
 for(const k of ['T1','T2'] as const){
  if(scope!=='all'&&k!==scope)continue;
  const part=read(k);
  if(!part||![part.total,...part.area].every(Number.isFinite))return null;
  sum.total+=part.total;
  part.area.forEach((n,i)=>sum.area[i]+=n);
  for(const [country,triple] of Object.entries(part.routes)){
   if(!Array.isArray(triple)||triple.length!==3||!triple.every(Number.isFinite))return null;
   const target=sum.routes[country]??=[0,0,0];
   triple.forEach((n,i)=>target[i]+=n);
  }
 }
 return sum;
}
// A total and gate counts have separate evidence from a destination matrix.
// Never feed partial counts into compare(), which treats absent routes as zero.
type Counts={total:number;area:(number|null)[]};
function counts(scope:CloseScope,days:number,read:(key:'T1'|'T2')=>Counts|null){
 const parts=(['T1','T2'] as const).filter(k=>scope==='all'||k===scope).map(read);
 function value(i:number){
  let n=0;
  for(const part of parts){
   const v=i<0?part?.total:part?.area[i];
   if(v==null||!Number.isSafeInteger(v)||v<0)return null;
   n+=v;
  }
  return n/days;
 }
 return {total:value(-1),area:[value(0),value(1)]};
}
export function dayCounts(d:CloseDay,scope:CloseScope){
 return counts(scope,1,key=>{
  const f=d.flights?.[key];
  return f?{total:f.total,area:[f.east,f.west]}:null;
 });
}
export function monthCounts(m:AirportFlightMonth|undefined,end:string,scope:CloseScope){
 if(!completeMonth(m,end))return null;
 return counts(scope,m.eligibleDays,key=>{
  const part=m.scopes?.[key],s=part?.sides;
  return part?{total:part.total,area:s?[s.EAST+s.CENTER,s.WEST+s.CENTER]:[null,null]}:null;
 });
}
export function partialMetrics(current:ReturnType<typeof dayCounts>|null|undefined,prior:ReturnType<typeof dayCounts>|null|undefined){
 if(current?.total==null)return [];
 const metric=(name:string,now:number,base:number|null|undefined)=>{
  const delta=base==null?null:now-base;
  return {name,now,delta,label:delta===null?'비교 확인 중':changeLabel(delta),rate:delta===null||base==null?'—':percent(delta,base)};
 };
 return [metric('출발',current.total,prior?.total),...locations.flatMap((name,i)=>{
  const v=current.area[i];
  return v==null?[]:[metric(name,v,prior?.area[i])];
 })];
}
export function dayWindow(d:CloseDay,scope:CloseScope){
 return aggregate(scope,1,k=>{
  const v=d.flights?.[k];
  return v?.zones?.routes&&Object.keys(v.zones.routes).length&&v.east!=null&&v.west!=null?{total:v.total,area:[v.east,v.west],routes:v.zones.routes}:null;
 });
}
export function monthWindow(m:AirportFlightMonth|undefined,end:string,scope:CloseScope){
 if(!completeMonth(m,end))return null;
 return aggregate(scope,m.eligibleDays,k=>{
  const part=m.scopes?.[k],s=part?.sides;
  if(!s||!part.destinationSides||!Object.keys(part.destinationSides).length)return null;
  const matrix:Matrix={};
  for(const [key,v] of Object.entries(part.destinationSides))matrix[key]=[v.EAST,v.WEST,v.CENTER];
  return {total:part.total,area:[s.EAST+s.CENTER,s.WEST+s.CENTER],routes:matrix};
 });
}
export function compare(a:WindowData,b:WindowData){
 // Cross multiply once, preserving exact zero for equal rates.
 const diff=(x:number,y:number)=>(x*b.days-y*a.days)/(a.days*b.days);
 const rows=routes.map(([key,name])=>{
  function count(data:WindowData,i:number){
   let n=0;
   for(const [code,r] of Object.entries(data.routes))
    if(code===key||groups[code]===key)n+=r[i]+r[2];
   return n;
  }
  const prior=[0,1].map(i=>count(b,i));
  return {name,prior:prior.map(n=>n/b.days),values:prior.map((n,i)=>diff(count(a,i),n))};
 });
 return {current:a.total/a.days,prior:b.total/b.days,delta:diff(a.total,b.total),areaPrior:b.area.map(n=>n/b.days),area:a.area.map((n,i)=>diff(n,b.area[i])),rows};
}
// Keep the two overlapping centre counts separate, just as in the detailed table.
export function topRoute(days:CloseDay[],scope:CloseScope){
 const [today,prior]=days;
 if(!today||!prior||prior.day!==shiftKstDay(today.day,-1))return null;
 const a=dayWindow(today,scope),b=dayWindow(prior,scope);
 if(!a||!b||!Object.keys(a.routes).length||!Object.keys(b.routes).length)return null;
 const bars=compare(a,b).rows.map(({name,values})=>{
  const side=Math.abs(values[0])>=Math.abs(values[1])?0:1;
  const delta=values[side];
  return {name,side,delta,other:values[1-side]};
 });
 const best=bars.reduce((x,y)=>Math.abs(y.delta)>Math.abs(x.delta)?y:x);
 return best.delta?{...best,bars}:null;
}
export const units=(n:number)=>Math.abs(n).toLocaleString('ko-KR',{maximumFractionDigits:1})+'편';
export const display=(n:number)=>!Number.isFinite(n)?'확인 중':(n>0?'+':n<0?'△ ':'')+(n!==0&&Math.abs(n)<.05?'0.1편 미만':units(n));
export function changeLabel(n:number){
 return !n?'변동 없음':(Math.abs(n)<.05?'0.1편 미만':units(n))+(n>0?' 증가':' 감소');
}
export function percent(n:number,prior:number){
 if(!(prior>0))return '—';
 if(n===0)return '0%';
 return formatCountChange(n/prior*100,v=>v.toFixed(1)+'%');
}
export function reportDetail(data:ReturnType<typeof compare>){
 const spread=(r:typeof data.rows[number])=>Math.abs(r.values[0]-r.values[1]);
 const lead=data.rows.reduce((a,b)=>spread(a)>=spread(b)?a:b);
 const highlight=spread(lead)>0?'동서 증감 차이 최대 · '+lead.name:'';
 const line=(name:string,n:number,base:number)=>({name,n,value:changeLabel(n),rate:percent(n,base)});
 const zones=locations.map((side,i)=>({
  total:line(side,data.area[i],data.areaPrior[i]),
  rows:data.rows.map(r=>line(r.name,r.values[i],r.prior[i])).sort((a,b)=>Math.abs(b.n)-Math.abs(a.n)),
 }));
 return {highlight,zones,total:line('출발',data.delta,data.prior)};
}
export function closeText(data:ReturnType<typeof compare>,heading:string,monthly:boolean,detail=reportDetail(data),note='중앙 포함, T1 구역은 본관 기준.'){
 const {highlight,zones,total}=detail;
 const metric=(r:typeof total)=>(r.name+' '+r.value).replaceAll(' ','\u00a0')+(r.rate==='—'?'':' ('+r.rate.replace(' ','\u00a0')+')');
 return [heading,(monthly?'일평균 출발 ':'출발 ')+units(data.current)+' · 비교 기준 '+units(data.prior)+' · '+metric({...total,name:''}).trim(),highlight,
  ...zones.map(z=>[metric(z.total),...z.rows.map(metric)].join('\n')),note];
}
