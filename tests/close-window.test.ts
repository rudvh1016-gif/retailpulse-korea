import test from 'node:test';
import assert from 'node:assert/strict';
import { dayCounts, monthCounts, partialMetrics, topRoute, closePair, compare, display, completeMonth, percent, reportDetail, monthLabel, passengerBreakdown } from '../lib/close-window';
import { observeWait } from '../lib/wait-episode';
import type {AirportFlightMonth} from '../lib/airport-monthly-metrics';
test('KST yesterday rolls forward, first day, leap year and January boundaries',()=>{
 assert.deepEqual(closePair('2026-12-21','2026-12'),['2026-12-20','2026-11-30']);
 assert.deepEqual(closePair('2026-12-22','2026-12'),['2026-12-21','2026-11-30']);
 assert.deepEqual(closePair('2026-12-21','2026-11'),['2026-11-30','2026-10-31']);
 assert.deepEqual(closePair('2026-12-21','2026-10'),['2026-10-31','2026-09-30']);
 assert.equal(closePair('2026-12-01','2026-12'),null);
 assert.deepEqual(closePair('2027-01-01','2026-12'),['2026-12-31','2026-11-30']);
 assert.deepEqual(closePair('2024-03-05','2024-03'),['2024-03-04','2024-02-29']);
});
test('normalize both sides before subtraction including routes; missing days never silently count as zero',()=>{
 const sample=(n:number,days:number)=>({total:n,days,area:[n,n],routes:{CN:[n,n,0] as [number,number,number]}});
 const d=compare(sample(11022,20),sample(16208,30));
 assert.equal(percent(d.delta,d.prior),'+2.0%');
 assert.equal(percent(3.9,30),'+13.0%');
 assert.equal(percent(-16.1,556.3),'△ 2.9%');
 assert.equal(percent(2,0),'—');
 assert.equal(reportDetail(d).zones[0].rows[0].rate,'+2.0%');
 assert.equal(display(d.delta),'+10.8편');assert.equal(d.rows[0].values[1],d.delta);
 assert.equal(display(compare(sample(16208,30),sample(17246,31)).delta),'△ 16.1편');
 assert.equal(display(compare(sample(30,30),sample(31,31)).delta),'0편');
 const days=Array.from({length:20},(_,i)=>'2026-12-'+String(i+1).padStart(2,'0'));
 const m={month:'2026-12',from:days[0],through:days[19],eligibleDays:20,includedDays:days,excludedDays:[]} as unknown as AirportFlightMonth;
 assert.ok(completeMonth(m,'2026-12-20'));assert.ok(!completeMonth(m,'2026-12-21'));
 days[2]=days[1];assert.ok(!completeMonth(m,'2026-12-20'));
});
test('alert includes verified outer T1 checkpoint minutes in addition to the main map',()=>{
 for(const zone of ['DG1_E','DG1_W','DG6_E','DG6_W']){
 const now=Date.now(),r={terminal:'T1',zone,observedAt:new Date(now).toISOString(),collectionStatus:'LIVE' as const,freshness:'LIVE',waitTimeMinutes:46,waitTimeRaw:'46'};
 assert.equal(observeWait('T1',[r],now)?.wait,'46분');
 assert.equal(observeWait('T1',[{...r,waitTimeMinutes:45,waitTimeRaw:'45'}],now),undefined);
 assert.equal(observeWait('T1',[{...r,zone:'DG7_W'}],now),undefined);
 }
});

test('MTD label and daily average use the same last closed KST day',()=>{
 assert.equal(monthLabel('2026-12-21','2026-12'),'12월 20일 MTD');
 assert.equal(monthLabel('2026-12-22','2026-12'),'12월 21일 MTD');
 assert.equal(monthLabel('2026-12-02','2026-12'),'12월 1일 MTD');
 assert.equal(monthLabel('2026-12-01','2026-12'),'확인 중');
 assert.equal(monthLabel('2026-12-21','2026-11'),'11월 마감');
 assert.equal(monthLabel('2027-01-02','2026-12'),'2026년 12월 마감');
 assert.equal(closePair('2026-12-21','2026-12')?.[0],'2026-12-20');
});
test('daily passengers compare like intervals but rank intensity by people per hour',()=>{
 const f={day:'2026-12-20',days:[[600,450,200,550,640,90],[620,430,200,490,610,90],[600,270,200,520,610,90]].map(T2=>({T1:null,T2}))};
 const d=passengerBreakdown(f,'T2','prior');
 assert.equal(d.peak?.label,'06–09시');assert.equal(d.peak?.average,150);
 assert.equal(d.biggest?.label,'11–16시');assert.equal(d.biggest?.delta.value,60);
 assert.equal(passengerBreakdown(f,'T2','week').biggest?.delta.value,180);
 assert.equal(passengerBreakdown(f,'all','prior').peak,null);
 assert.equal(passengerBreakdown(f,'T1','prior').biggest,null);
});

test('home compares the same route in each side, respects scope and never invents missing days',()=>{
 const block=(cn:[number,number,number])=>({total:cn[0]+cn[1]+cn[2],east:cn[0]+cn[2],west:cn[1]+cn[2],countries:null,zones:{routes:{CN:cn}}});
 const days=[{day:'2026-12-23',flights:{T1:block([4,8,1]),T2:block([9,3,2])}},
             {day:'2026-12-22',flights:{T1:block([9,6,2]),T2:block([2,4,2])}}];
 const {bars,...lead}=topRoute(days,'T1')!;
 assert.deepEqual(bars.map(b=>b.delta),[-6,0,0,0,0]);
 assert.deepEqual(lead,{name:'중국행',side:0,delta:-6,other:1});
 assert.equal(topRoute(days,'T2')?.delta,7);
 assert.equal(topRoute(days,'all')?.delta,1);
 assert.equal(topRoute([days[0],{...days[1],flights:{...days[1].flights,T1:null}}],'all'),null);
 assert.equal(topRoute([days[0],days[0]],'T1'),null);
 assert.equal(topRoute([days[0],{...days[0],day:days[1].day}],'T1'),null);
});

test('partial close keeps verified figures separate from unavailable dates and routes',()=>{
 const flight={total:314,countries:null,east:88,west:88};
 const current={day:'2026-12-23',flights:{T1:flight,T2:null}};
 const t1=dayCounts(current,'T1');
 assert.equal(dayCounts(current,'all').total,null);
 assert.equal(partialMetrics(t1,null)[0].delta,null);
 const prior={total:300,area:[77,86]};
 assert.deepEqual(partialMetrics(t1,prior).map(r=>r.delta),[14,11,2]);
 assert.equal(partialMetrics({total:314,area:[null,null]},prior).length,1);
 const month={month:'2026-12',from:'2026-12-01',through:'2026-12-02',includedDays:['2026-12-01','2026-12-02'],excludedDays:[],eligibleDays:2,scopes:{T1:{total:628}}} as unknown as AirportFlightMonth;
 assert.equal(monthCounts(month,'2026-12-02','T1')?.total,314);
 assert.equal(monthCounts(month,'2026-12-03','T1'),null);
 assert.equal(monthCounts(month,'2026-12-02','all')?.total,null);
});
