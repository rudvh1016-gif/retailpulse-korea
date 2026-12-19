import {test} from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
import {readFileSync} from 'node:fs';
import {createElement as h} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AirportFocusData} from '../app/airport-focus-data';
import type {GlanceOverviewContext} from '../app/airport-glance-preview';
register(new URL('./helpers/static-css-loader.mjs',import.meta.url));
const {OverviewHeadline}=await import('../app/airport-focus-preview');
const context:GlanceOverviewContext={day:'2026-10-21',scope:'T2',flights:264,passengers:43319,transferPassengers:9600,referenceSum:52919,flightComparison:null,flightBaseline:{mean:261.6,delta:2.4,percent:.9,days:30,start:'2026-09-01',end:'2026-09-30',previous:true},passengerBaseline:{month:'2026-09',start:'2026-09-01',end:'2026-09-30',expectedDays:30,completeDays:30,status:'COMPLETE',mean:60000,missingDates:[]}};
const render=(values=context,lang:'ko'|'en'|'zh'|'ja'='ko')=>renderToStaticMarkup(h(AirportFocusData.Provider,{value:{asOf:'2026-10-21',trends:[],checkedAt:null,preview:false,failed:false}},h(OverviewHeadline,{context:values,lang,onCountries:()=>{},onPrepare:()=>{}})));
test('approved briefing moves component counts before both comparisons without duplicating them',()=>{
 const html=render();
 assert.match(html,/data-brief-cards="approved"/);assert.match(html,/2026\/10\/21 기준 · T2/);
 assert.equal((html.match(/class="focus-brief-parts focus-passenger-parts"/g)??[]).length,1);
 assert.ok(html.indexOf('focus-passenger-total')<html.indexOf('focus-brief-parts'));
 assert.ok(html.indexOf('focus-brief-parts')<html.indexOf('focus-week-comparison'));
 for(const text of ['52,919명','출국 43,319명','환승 9,600명','264편','7,081명/일','감소','△ 12%'])assert.ok(html.includes(text),text);
 assert.match(html,/data-direction="down"/);assert.doesNotMatch(html,/class="focus-passenger-calculation"/);assert.doesNotMatch(html,/>계산 기준</);assert.doesNotMatch(html,/focus-report-basis|focus-calculation-evidence|숫자 비교 기준/);
});
test('pending and unavailable comparisons remain distinct and never become zero',()=>{
 const values={...context,flights:null,passengers:null,transferPassengers:null,referenceSum:null,flightBaseline:null,passengerBaseline:null,weekPending:true,comparisonPending:true};
 const pending=render(values);assert.equal((pending.match(/data-metric-state="pending"/g)??[]).length,2);
 assert.ok(pending.includes('비교자료 확인 중'));assert.ok(pending.includes('선택일 단순합계 확인 중'));
 assert.doesNotMatch(pending,/>0명<|>0편<|52,919|264편/);
 const unavailable=render({...values,weekPending:false,comparisonPending:false});assert.ok(unavailable.includes('비교 불가'));assert.ok(unavailable.includes('같은 기준의 수집분 일평균 없음'));
});
test('other locales keep original presentation scope and original component-count disclosure',()=>{
 for(const lang of ['en','zh','ja'] as const){const html=render(context,lang);assert.doesNotMatch(html,/data-brief-cards|focus-brief-emblem|focus-brief-parts/);assert.match(html,/<summary[^>]+aria-describedby=/);assert.match(html,/focus-report-basis/);}
});
test('approved stylesheet stays scoped and uses CSS-only breakpoint layout without data or animation changes',()=>{
 const css=readFileSync('app/airport-focus-cards.css','utf8');
 for(const line of css.split('\n').filter(line=>line.includes('{')&&!line.trim().startsWith('@')))assert.ok(line.includes('[data-brief-cards=approved]'),line);
 assert.match(css,/@media\(max-width:700px\)/);assert.match(css,/grid-column:1;grid-row:3/);
 assert.match(css,/summary:focus-visible/);assert.match(css,/forced-colors:active/);
 assert.doesNotMatch(css,/animation:|transition:|backdrop-filter:blur|linear-gradient/);
});

for(const [direction,delta] of [['up',1000],['down',-1000],['neutral',0]] as const)test(`both metric comparisons retain ${direction} direction and percentage symbols`,()=>{
 const html=render({...context,referenceSum:60000+delta,flights:300+delta/1000,flightBaseline:{mean:300,delta:delta/1000,percent:delta/3000,days:30,start:'2026-09-01',end:'2026-09-30',previous:true}});
 const people=html.slice(html.indexOf('class="focus-passenger-comparison"'),html.indexOf('class="focus-core-metric focus-flight-metric"'));
 const flights=html.slice(html.indexOf('class="focus-flight-comparison"'),html.indexOf('class="focus-selected-country-stack"'));
 for(const metric of [people,flights]){
  assert.ok(metric.includes(`data-direction="${direction}"`));
  if(direction==='down'){assert.ok(metric.includes('△ '));assert.ok(metric.includes('감소'));}
  if(direction==='up'){assert.match(metric,/class="change-rate" data-direction="up">\+/);assert.ok(metric.includes('증가'));}
  if(direction==='neutral'){assert.ok(metric.includes('차이 없음'));assert.ok(metric.includes('0%'));}
 }
 assert.doesNotMatch(html,/공항 리테일 분석/);
});

test('Korean bottom comparison disclosure and its grey evidence are removed rather than relocated',()=>{
 const passengerBaseline={...context.passengerBaseline!,status:'PARTIAL' as const,mean:null,completeDays:22,missingDates:Array.from({length:8},(_,i)=>`2026-09-${i+23}`),observedDays:Array.from({length:22},(_,i)=>({date:`2026-09-${String(i+1).padStart(2,'0')}`,departures:50000,transfers:10000}))};
 for(const values of [context,{...context,passengerBaseline},{...context,referenceSum:null,passengerBaseline:null}]){
  const html=render(values);
  assert.doesNotMatch(html,/focus-report-basis|focus-calculation-evidence|숫자 비교 기준|계산 기준|1,320,000|환승은 도착 기준 예보/);
  assert.match(html,/예상 인원 · 단순합계/);assert.match(html,/출국 43,319명/);assert.match(html,/환승 9,600명/);
 }
});

test('Japanese overview keeps dates, totals and comparison notes localized from timetable to verified records',()=>{
 const weekReference={day:context.day,previousDay:'2026-10-14',passengers:{all:null,T1:null,T2:55620},flights:{all:560,T1:160,CONCOURSE:139,T2:261},selectedFlights:null};
 const held={...context,flights:267,weekReference,interruptedFlights:{retrievedAt:'2026-10-20T00:19:53Z',referenceMean:255.6,referenceBasis:'2026-09月 全月収集分の日平均'},flightBaseline:null};
 const cards=(values:GlanceOverviewContext)=>{
  const html=render(values,'ja');
  const visible=html.slice(html.indexOf('<section class="focus-report"'),html.indexOf('<div class="focus-selected-country-stack"'));
  const notes=html.slice(html.indexOf('<details class="focus-report-basis"'));
  assert.doesNotMatch(visible+notes,/[가-힣]|\d{4}-\d\d-\d\d/);
  assert.match(visible,/2026\/10\/21/);
  assert.match(notes,/比較基準/);
  return visible+notes;
 };
 const before=cards(held);
 for(const label of ['公式の事前出発予定','267便','261便','52,919人','出国 43,319人','乗継 9,600人'])assert.ok(before.includes(label),label);
 assert.match(before,/2026年09月 全月収集分の日平均/);
 assert.doesNotMatch(before,/\+6便|日平均 · 収集日の日平均/);
 const after=cards({...context,flights:267,weekReference:{...weekReference,selectedFlights:{all:582,T1:173,CONCOURSE:142,T2:267}}});
 for(const label of ['出発予定便','267便','+6便','2026/09/01','2026/09/30','261.6便'])assert.ok(after.includes(label),label);
 const pending={...context,flights:null,referenceSum:null,flightBaseline:null,passengerBaseline:null,weekPending:true,comparisonPending:true};
 assert.match(cards(pending),/比較資料を確認中/);
 assert.match(cards({...pending,comparisonPending:false,weekPending:false}),/比較不可/);
});
