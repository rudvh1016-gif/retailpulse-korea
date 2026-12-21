import test from 'node:test';
import assert from 'node:assert/strict';
import { closePair, compare, display, completeMonth, percent, reportDetail } from '../lib/close-window';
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
