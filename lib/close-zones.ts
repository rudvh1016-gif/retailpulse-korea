import { shiftKstDay } from './kst';
import { launchDay } from './t2-integration';

// Disjoint east, west, centre; an optional second triple for the T2 operating carrier cohort.
export type Triple = [number, number, number];
export type Matrix = Record<string, Triple>;
export type Zones = { routes: Matrix; integrated?: Matrix };
export type MonthReview = { month: string; previous: string; days: number; baseDays: number;
 T1?: string[]; T2?: string[] };
export const tracking = (day:string) => day >= launchDay && day < '2027-12-17';
export const closesMonth = (day:string) => shiftKstDay(day,1).endsWith('-01');
const labels = ['동편·중앙','서편·중앙'];
const keys = (a:Matrix,b:Matrix) => [...new Set([...Object.keys(a),...Object.keys(b)])].sort();
const n = (row:Triple|undefined, i:number) => row ? row[i]+(i===2?0:row[2]) : 0;
const sum = (a:Matrix,i:number) => Object.values(a).reduce((v,r)=>v+n(r,i),0);
const digits = (x:number) => x.toLocaleString('ko-KR',{maximumFractionDigits:2});
const signed = (v:number,mean=false) => v===0?'변동 없음':
 (v>0?'+':'△ ')+(mean&&Math.abs(v)<1?'1편 미만':digits(mean?Math.round(Math.abs(v)):Math.abs(v))+'편');
let names:Intl.DisplayNames|undefined;
function country(code:string) {
 if(code==='CN')return '중국';
 names??=new Intl.DisplayNames(['ko'],{type:'region'});
 return names.of(code)??code;
}
function changes(a:Matrix,b:Matrix,i:number,days=1,baseDays=1,limit=Infinity){
 const differences=keys(a,b).map(code=>({code,delta:n(a[code],i)*baseDays-n(b[code],i)*days}))
  .filter(d=>d.delta).sort((x,y)=>Math.abs(y.delta)-Math.abs(x.delta));
 if(!differences.length)return '국가별 변동 없음';
 return [1,-1].map(sign=>{
  const rows=differences.filter(d=>d.delta*sign>0);
  if(!rows.length)return '';
  return (sign===1?'증가  ':'감소  ')+rows.slice(0,limit).map(d=>country(d.code)+' '+signed(d.delta/(days*baseDays),days>1||baseDays>1)).join(', ')+
   (rows.length>limit?' 외 '+(rows.length-limit)+'곳':'');
 }).filter(Boolean).join('\n');
}
function opposite(a:Matrix,b:Matrix){
 const rows=keys(a,b).map(code=>{
  const east=n(a[code],0)-n(b[code],0),west=n(a[code],1)-n(b[code],1);
  return {code,east,west};
 }).filter(x=>x.east*x.west<0).sort((x,y)=>Math.abs(y.east-y.west)-Math.abs(x.east-x.west));
 if(!rows.length)return [];
 return ['두 구역의 증감 방향이 다른 목적지\n'+rows.slice(0,3).map(x=>country(x.code)+' · 동편·중앙 '+signed(x.east)+' / 서편·중앙 '+signed(x.west)).join('\n')];
}
export function dailyZones(a?:Zones,b?:Zones,w?:Zones,detail=false){
 if(!a||!b)return ['구역별 목적지 증감 확인 중'];
 const lines=labels.map((label,i)=>{
  const shift=changes(a.routes,b.routes,i);
  let text=label+' · 전일 대비\n'+shift;
  if(w)text+='\n전주 동요일 · '+changes(a.routes,w.routes,i,1,1,2);
  return text;
 });
 lines.push(...opposite(a.routes,b.routes));
 const centre=sum(a.routes,2)-sum(b.routes,2);
 if(centre||changes(a.routes,b.routes,2)!=='국가별 변동 없음')
  lines.push('공통 중앙만 '+signed(centre)+' · '+changes(a.routes,b.routes,2,1,1,2));
 if(detail){
  const current=a.integrated,prior=b.integrated;
  lines.push(current&&prior?'통합 항공편 · 전일 대비\n'+labels.map((label,i)=>label+' '+signed(sum(current,i)-sum(prior,i))+' · '+changes(current,prior,i,1,1,2)).join('\n'):'통합 항공편 분류 확인 중');
 }
 return lines;
}
export function combine(days:Zones[]):Zones{
 function add(matrices:Matrix[]){
  const matrix:Matrix={};
  for(const data of matrices)for(const [code,values] of Object.entries(data)){
   const total=matrix[code]??=[0,0,0];
   for(let i=0;i<3;i++)total[i]+=values[i];
  }
  return matrix;
 }
 return {routes:add(days.map(x=>x.routes)),integrated:days.every(x=>x.integrated)?add(days.map(x=>x.integrated!)):undefined};
}
function mean(a:Matrix,b:Matrix,i:number,days:number,baseDays:number){
 return signed((sum(a,i)*baseDays-sum(b,i)*days)/(days*baseDays),true);
}
export function cohortReview(a:Zones,b:Zones,days:number,baseDays:number){
 const now=a.integrated,prior=b.integrated;
 if(!now||!prior)return '통합 항공편 분류 확인 중';
 return labels.map((label,i)=>label+' '+mean(now,prior,i,days,baseDays)+' · '+changes(now,prior,i,days,baseDays,2)).join('\n');
}
export function monthLines(days:Zones[],prior:Zones[],month:string,integrated:boolean){
 const a=combine(days),b=combine(prior),d=days.length,p=prior.length;
 const lines=labels.map((label,i)=>{
  const now=sum(a.routes,i),base=sum(b.routes,i);
  return label+' '+digits(base)+'편 → '+digits(now)+'편 ('+signed(now-base)+')\n'+
   changes(a.routes,b.routes,i,1,1,3)+'\n하루 평균 '+mean(a.routes,b.routes,i,d,p)+' · '+changes(a.routes,b.routes,i,d,p,2);
 });
 lines.push(...opposite(a.routes,b.routes));
 lines.push('공통 중앙만 '+signed(sum(a.routes,2)-sum(b.routes,2))+' · '+changes(a.routes,b.routes,2,1,1,2));
 if(integrated){
  lines.push('통합 항공편 · 전달 대비 하루 평균\n'+cohortReview(a,b,d,p));
  if(month===launchDay.slice(0,7)){
   const cut=Number(launchDay.slice(-2))-1;
   lines.push('통합 전후 하루 평균 · 12/17~31과 12/1~16 비교\n'+cohortReview(combine(days.slice(cut)),combine(days.slice(0,cut)),d-cut,cut));
  }
 }
 return lines;
}
