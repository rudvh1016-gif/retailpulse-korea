import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {ArrivalCountry} from '../lib/arrival-allowance-guidance';
import snapshot from '../data/airport-focus-preview/arrival-allowances.json';
import {ArrivalReviewedOverview} from '../app/arrival-reviewed-overview';
import {readFileSync} from 'node:fs';
const countries=snapshot.countries as unknown as ArrivalCountry[];

test('home entry keeps the preparation calculator outside its eager dependency graph',()=>{
 const glance=readFileSync('app/airport-focus-production.tsx','utf8');
 const route=readFileSync('app/[locale]/[slug]/page.tsx','utf8');
 assert.doesNotMatch(glance,/arrival-allowances-preview|airport-preparation-production/);
 assert.match(route,/import \{AirportPreparation\} from "\.\.\/\.\.\/airport-preparation-production"/);
});
test('preparation route synchronously supplies its initial screen and reviewed guide before client hydration',()=>{
 const route=readFileSync('app/[locale]/[slug]/page.tsx','utf8'),shell=readFileSync('app/retailpulse-app.tsx','utf8'),production=readFileSync('app/airport-preparation-production.tsx','utf8');
 assert.match(route,/AirportPreparation=\{slug === "airport-prepare" \? AirportPreparation : undefined\}/);
 assert.match(shell,/AirportPreparation = LazyAirportPreparation/);
 assert.match(production,/import ArrivalAllowances from '\.\/arrival-allowances-preview'/);
 assert.doesNotMatch(production,/const ArrivalAllowances=dynamic/);
});
test('initial overview shows scoped amounts without source links or personal conclusions',()=>{
 const before=JSON.stringify(snapshot);
 for(const lang of ['ko','en','zh','ja'] as const){
  const html=renderToStaticMarkup(createElement(ArrivalReviewedOverview,{countries,lang}));
  for(const country of countries)assert.ok(html.includes('data-country="'+country.id+'"'));
  assert.doesNotMatch(html,/<a |원문|<select|<details|<time|3,000위안/);
  assert.match(html,/5,000/);assert.match(html,/2,000/);
  if(lang==='ko')assert.match(html,/거주자 · 해외 취득품.*5,000위안.*비거주자 · 중국에 남길 물품.*2,000위안.*초과분.*전액 과세/);
  else assert.doesNotMatch(html,/[가-힣]/);
 }
 assert.equal(JSON.stringify(snapshot),before);
});
test('missing manual review never borrows a collection timestamp or claims verification',()=>{
 const country={...countries[0],verifiedAt:undefined,checkedAt:'2099-12-31'};
 const html=renderToStaticMarkup(createElement(ArrivalReviewedOverview,{countries:[country]}));assert.match(html,/적용 기준 확인 필요/);assert.doesNotMatch(html,/2099-12-31|5,000/);
});

import {register} from 'node:module';
register(new URL('./helpers/static-css-loader.mjs',import.meta.url));
const {default:ArrivalAllowancesPreview}=await import('../app/arrival-allowances-preview');
test('calculator initial server render contains the visible overview and no selected country or traveler result',()=>{
 const html=renderToStaticMarkup(createElement(ArrivalAllowancesPreview,{}));assert.match(html,/data-testid="arrival-reviewed-overview"/);assert.match(html,/<option value="" selected="">선택하세요<\/option>/);assert.doesNotMatch(html,/class="arrival-result/);assert.ok(html.indexOf('aria-label="도착 국가·지역"')<html.indexOf('data-testid="arrival-reviewed-overview"'));
});
