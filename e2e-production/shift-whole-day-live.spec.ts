import {test,expect} from '@playwright/test';
import {BUSINESS_KEY} from '../lib/business-preferences';
import {kstDayOf,shiftKstDay} from '../lib/kst';
import {AIRPORT_SIDES_VERSION} from '../lib/airport-sides';
import type {FlightsPayload} from '../app/flights-client';
import type {GlanceWeekReference} from '../lib/glance-week-comparison';
import type {AirportHistoryPayload} from '../app/airport-history-client';

// Run only ordinary public page requests. Never dispatch collection or write to D1.
for (const terminal of ['T1','T2'] as const) {
 test(`whole-day shift has verified comparison for ${terminal}`,async({page})=>{
  const now=new Date(),day=kstDayOf(now.toISOString()),weekDay=shiftKstDay(day,-7);
  const prevEnd=shiftKstDay(day.slice(0,7)+'-01',-1),prevStart=prevEnd.slice(0,7)+'-01';
  await page.addInitScript(({key,terminal})=>{
   localStorage.setItem(key,JSON.stringify({version:1,place:'airport',terminal,side:'EAST',hours:null}));
  },{key:BUSINESS_KEY,terminal});
  const reply=(path:string)=>page.waitForResponse(response=>{
   const u=new URL(response.url());return u.pathname===path&&u.searchParams.get('date')===day;
  },{timeout:30_000});
  const api=Promise.all([reply('/api/live/flights'),reply('/api/live/glance-week-reference'),reply('/api/live/airport-days')]);
  const [f,w,h]=await Promise.all([api,page.goto(`/ko?insight=briefing&date=${day}&terminal=${terminal}`)]).then(([responses])=>responses);
  for(const x of [f,w,h])expect(x.ok(),`${x.url()} HTTP ${x.status()}`).toBe(true);
  const board:FlightsPayload=await f.json(),reference:GlanceWeekReference|null=(await w.json()).data,history:AirportHistoryPayload=await h.json();
  expect(board.serviceDateKst).toBe(day);expect(history.date).toBe(day);
  const section=page.getByTestId('shift-briefing').first();
  const week=section.getByTestId('shift-comparison-week').first(),month=section.getByTestId('shift-comparison-month').first();
  const snapshot=reference?.selectedCardSnapshot??reference?.selectedFlightSnapshot;
  const totals=reference?.selectedCardSnapshot?.totals??reference?.selectedFlights;
  // The daily canary must fail if the production data is still unverifiable
  // after the morning collection window; a post-deploy check can run at midnight.
  if(!snapshot||!totals){
   await expect(week).not.toHaveAttribute('data-delta',/./);
   if(process.env.RPK_BRIEFING_DAILY==='1')throw new Error('CURRENT_SCAN_WITNESS_MISSING');
   return;
  }
  expect(snapshot.day).toBe(day);expect(reference?.previousDay).toBe(weekDay);
  expect(board.basis).toBe('COLLECTED_FLIGHT_RECORDS');expect(board.truncated).toBe(false);
  expect(Date.parse(snapshot.retrievedAt),'flight board and witness must use the same collection').toBe(Date.parse(board.retrievedAt??''));
  const total=terminal==='T1'?totals.T1+totals.CONCOURSE:totals.T2;
  const valid=(d:AirportHistoryPayload['history'][number][typeof terminal])=> d.complete===true
    && d.sidesVersion===AIRPORT_SIDES_VERSION && d.hours.length===24
    && d.hours.reduce((sum,n)=>sum+n,0)===d.total;
  const previous=history.history.map(row=>row[terminal]).filter(d=>d.day===weekDay&&valid(d));
  expect(previous.length,'complete last-week day missing').toBe(1);
  const candidates=history.history.map(row=>row[terminal]).filter(d=>prevStart<=d.day&&d.day<=prevEnd);
  const monthly=candidates.filter(d=>valid(d)&&candidates.filter(row=>row.day===d.day).length===1);
  expect(monthly.length,'no verified days in previous month').toBeGreaterThan(0);
  const average=monthly.reduce((sum,d)=>sum+d.total,0)/monthly.length;
  await expect(section.getByTestId('shift-count').locator('strong')).toHaveText(new Intl.NumberFormat('ko').format(total));
  const detailDifference=new Set(board.flights.filter(row=>row.direction==='departure'&&row.status!=='cancelled')
   .map(row=>row.physicalFlightId)).size-totals.all;
  if(detailDifference!==0&&reference?.selectedCardSnapshot&&!reference.selectedFlightSnapshot){
   const text=detailDifference<0?`공항 전체 상세 목록 ${Math.abs(detailDifference)}편 부족`:`공항 전체 상세 목록에 ${detailDifference}편 더 있음`;
   await expect(section.getByTestId('shift-coverage-note')).toContainText(text);
  }
  await expect(week).toHaveAttribute('data-baseline',String(previous[0].total));
  await expect(week).toHaveAttribute('data-delta',String(total-previous[0].total));
  await expect(month).toHaveAttribute('data-baseline',String(average));
  await expect(month).toHaveAttribute('data-delta',String(total-average));
 });
}
