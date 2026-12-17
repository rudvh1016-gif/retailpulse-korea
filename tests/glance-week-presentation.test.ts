import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {GlanceWeekComparison} from '../app/glance-week-comparison';
import type {GlanceWeekReference} from '../lib/glance-week-comparison';
// Synthetic single-day arithmetic only, not production data.
const reference:GlanceWeekReference={day:'2026-10-30',previousDay:'2026-10-23',passengers:{all:100,T1:60,T2:40},flights:{all:10,T1:5,CONCOURSE:2,T2:3},selectedFlights:{all:9,T1:4,CONCOURSE:2,T2:3}};
for(const lang of ['ko','en','zh','ja'] as const)test(`${lang}: weekly count units, dates and decrease accessibility are distinct from daily means`,()=>{
 for(const kind of ['people','flights'] as const){
  const markup=renderToStaticMarkup(h(GlanceWeekComparison,{total:kind==='people'?90:9,day:reference.day,scope:'all',reference,kind,lang}));
  assert.match(markup,/①/);assert.match(markup,/2026\/10\/23/);assert.match(markup,/data-direction="down"/);assert.match(markup,/△ 10%/);
  assert.doesNotMatch(markup,/명\/일|편\/일|people\/day|flights\/day|人\/天|班\/天|人\/日|便\/日/);
  if(lang!=='ko')assert.doesNotMatch(markup,/[가-힣]/);
 }
 const missing=renderToStaticMarkup(h(GlanceWeekComparison,{total:90,day:reference.day,scope:'all',reference:null,kind:'people',lang}));
 assert.match(missing,/①/);assert.match(missing,/2026\/10\/23/);assert.doesNotMatch(missing,/change-rate|0%/);
 const zero=renderToStaticMarkup(h(GlanceWeekComparison,{total:90,day:reference.day,scope:'all',reference:{...reference,passengers:{all:0,T1:0,T2:0}},kind:'people',lang}));
 assert.doesNotMatch(zero,/%/);assert.match(zero,/90/);
});

test('weekly basis keeps the same explicit small-type precedence as the existing daily-average basis',()=>{
 const css=readFileSync('app/airport-focus-preview.css','utf8');
 assert.match(css,/\.focus-week-basis\{display:block;font-size:11px!important;/);
 assert.match(css,/@media\(max-width:600px\)\{[\s\S]*?\.focus-week-basis\{font-size:10px!important\}/);
});

test('current schedule comparisons retain values without the removed collection-time note',()=>{
 const today=new Date(Date.now()+9*3_600_000).toISOString().slice(0,10),previousDay=new Date(Date.parse(today+'T00:00:00Z')-7*86_400_000).toISOString().slice(0,10);
 const ref={...reference,day:today,previousDay,selectedFlightSnapshot:{day:today,retrievedAt:today+'T00:00:00+09:00',provisional:true as const}};
 for(const lang of ['ko','en','zh','ja'] as const){
  const markup=renderToStaticMarkup(h(GlanceWeekComparison,{total:9,day:today,scope:'all',reference:ref,kind:'flights',lang}));
  assert.doesNotMatch(markup,/focus-week-snapshot|00:00|KST/);assert.match(markup,/data-direction="down"/);assert.match(markup,/△ 10%/);assert.match(markup,new RegExp(previousDay.replaceAll('-', '/')));assert.doesNotMatch(markup,/명\/일|편\/일|flights\/day|班\/天|便\/日/);
  if(lang!=='ko')assert.doesNotMatch(markup,/[가-힣]/);
 }
});


test('phone comparison rows share one smaller size with precedence over metric paragraphs',()=>{
 const css=readFileSync('app/airport-focus-preview.css','utf8');
 // Four class selectors beat the three-class + p metric rule that formerly kept ① at 16px.
 assert.match(css,/@media\(max-width:600px\)\{\s*\.airport-focus-shell \.focus-report \.focus-core-metric :is\(\.focus-week-change,\.focus-comparison-change,\.daily-comparison-change,\.focus-comparison-unavailable\)\{font-size:12px;line-height:1.5;overflow-wrap:anywhere\}/);
 assert.match(css,/\.focus-week-change\{font-size:16px;font-weight:700/);
 assert.match(css,/:is\(\.focus-comparison-change,\.daily-comparison-change\)\{order:-1;font-size:16px;font-weight:700/);
 assert.match(css,/\.focus-comparison-unavailable\{font-size:16px;font-weight:700/);
});
