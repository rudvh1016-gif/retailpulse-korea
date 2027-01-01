import {test,expect,type Page,type TestInfo} from '@playwright/test';
import {dutyFreeDatedPresentation,dutyFreeSources,kstExchangeDate,validDutyFreeSnapshot} from '../lib/duty-free-exchange';
import {expectedExchangeTime,initialExchangeQuote} from './exchange-evidence';
import {validDutyFreeRecent,type DutyFreeRecent} from '../lib/duty-free-recent';

// Real public reads only: no fixtures, mocked responses, clock changes or provider requests.
async function openPanel(page:Page){
 const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/live/duty-free-exchange');
 const navigation=await page.goto('/ko/airport');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const received=await response,snapshot=await received.json().catch(()=>null);
 const panel=page.getByTestId('airport-duty-free-exchange');await panel.locator('.duty-free-rate-sources>summary').click();
 await expect(panel.locator('[data-rate-day="today"]')).toBeVisible();
 await expect(panel.locator('.duty-free-origin a')).toHaveAttribute('href',dutyFreeSources.koreaexim);
 await expect(panel.locator('.duty-free-origin')).toContainText('실제 결제 금액은 매장에 따라 다를 수 있습니다.');
 // Previous verified evidence has its own dated line when today's quote is absent.
 // It must never appear in the current-day field or as an undated amount.
 const now=Date.now(),today=kstExchangeDate(now)!;
 const rows=received.ok()&&validDutyFreeSnapshot(snapshot)?dutyFreeDatedPresentation(snapshot,now):[];
 const last=rows.filter(row=>row.serviceDateKst<=today).at(-1);
 const prior=panel.locator('[data-rate-day="previous"]');
 await expect(panel.locator('[data-rate-day="next"]')).toHaveCount(0);
 if(last&&last.serviceDateKst<today){
  await expect(prior).toHaveCount(1);
  await expect(prior).toContainText('지난 확인 환율');
  await expect(prior.locator(`time[datetime="${last.serviceDateKst}"]`)).toHaveText(last.serviceDateKst.replaceAll('-', '/'));
  await expect(prior.locator(`time[datetime="${last.verifiedAt}"]`)).toBeVisible();
  const amount=new Intl.NumberFormat('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(last.krwPerUnit);
  await expect(prior).toContainText(`1 USD = ${amount}원`);
  await expect(panel.locator('[data-rate-day="today"]')).not.toContainText('1 USD =');
  await expect(panel.locator('[data-rate-day="today"]')).not.toHaveAttribute('data-state','VERIFIED');
 }else{
  await expect(prior).toHaveCount(0);
 }
 await expect(panel.locator('.duty-free-recent-source')).toHaveCount(0);
 await expect(panel).not.toContainText('공항 현장 매장의 동일 적용 여부');
 return {panel,snapshot,httpStatus:received.status(),received,navigation};
}
async function openHistory(page:Page,info:TestInfo){
 const {panel}=await openPanel(page);
 const pending=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/live/duty-free-exchange/recent');
 await panel.locator('.duty-free-monthly-toggle').click();const response=await pending,data=await response.json().catch(()=>null);
 if(!response.ok()||!validDutyFreeRecent(data)){
  await expect(panel.locator('.duty-free-monthly [role="status"]')).toHaveText('최근 환율 조회 실패');
  await panel.locator('.duty-free-rate-detail').screenshot({path:info.outputPath('live-exchange-history-unavailable.png')});
  test.skip(true,`Live stored history unavailable (HTTP ${response.status()}); interaction is not verified.`);
 }
 const history=data as DutyFreeRecent;
 if(history.observedDays===7){
  await expect(panel.locator('.home6')).toHaveAttribute('aria-label',`${history.start.replaceAll('-', '/')} ~ ${history.end.replaceAll('-', '/')} KST · KRW / USD`);
  await expect(panel.locator('.k6dates [data-day]')).toHaveCount(7);
  for(const [i,day] of history.days.entries())await expect(panel.locator(`.k6dates [data-day="${i}"]`)).toHaveAccessibleName(`${day.date.slice(5).replace('-','.')} ${rate(history,i)}원, 마지막 날과 비교`);
 }else await expect(panel.locator('figcaption')).toContainText(`${history.start.replaceAll('-', '/')} ~ ${history.end.replaceAll('-', '/')} KST`);
 const observed=history.days.flatMap((day,index)=>day.krwPerUsd===null?[]:[index]);
 if(!observed.length){
  await expect(panel.locator('.duty-free-monthly [role="status"]')).toHaveText('자료 없음');
  await panel.locator('.duty-free-rate-detail').screenshot({path:info.outputPath('live-exchange-no-observations.png')});
  test.skip(true,'Live history has no verified observations; value interaction is not verified.');
 }
 console.log('LIVE_FX_HISTORY',JSON.stringify({asOfDateKst:history.asOfDateKst,start:history.start,end:history.end,observedDays:history.observedDays,days:history.days}));
 return {panel,history,observed};
}
const rate=(history:DutyFreeRecent,i:number)=>history.days[i].krwPerUsd!.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2});
function interaction(panel:import('@playwright/test').Locator,history:DutyFreeRecent){
 const full=history.observedDays===7;
 const slider=full?panel.locator('.home6 .k6stage'):panel.getByRole('slider');
 const position=(i:number)=>full?(i+0.5)/7:(48+i*256/6)/332;
 const verifyTouch=async(i:number)=>{
  if(!full)return expect(panel.locator('.duty-free-month-readout')).toHaveText(exact(history,i));
  await expect(slider.locator(`[data-day="${i}"]`)).toHaveAttribute('aria-pressed','true');
  const value=panel.locator(i===6?'.home6 .k6value':'.home6 .k8tag');
  await expect(value).toBeVisible();
  await expect(value).toHaveText(rate(history,i)+'원');
 };
 return {slider,position,verifyTouch};
}
const exact=(data:DutyFreeRecent,i:number)=>`${data.days[i].date.replaceAll('-', '/')} · ${new Intl.NumberFormat('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(data.days[i].krwPerUsd!)} KRW / USD`;

test('live exchange summary shows only genuine today evidence',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});const {panel,snapshot,httpStatus,received,navigation}=await openPanel(page);
 const today=panel.locator('[data-rate-day="today"]');
 if(httpStatus===200&&validDutyFreeSnapshot(snapshot)){
  const current=dutyFreeDatedPresentation(snapshot,Date.now()).find(row=>row.current);
  if(current){
   await expect(today).toHaveAttribute('data-rate-date',current.serviceDateKst);await expect(today).toHaveAttribute('data-state','VERIFIED');
   const amount=new Intl.NumberFormat('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(current.krwPerUnit)+'원';
   await expect(today.locator('.duty-free-today-value strong')).toHaveText(amount);
   const initial=navigation?.ok()?await page.evaluate(initialExchangeQuote,await navigation.text()):null;
   const expected=expectedExchangeTime({day:current.serviceDateKst,amount,verifiedAt:current.verifiedAt},initial,{
    age:await received.headerValue('age'),date:await received.headerValue('date'),
   });
   expect(current.vendor).toBe('koreaexim');
   await expect(today.locator('.duty-free-publication time')).toHaveAttribute('datetime',current.publicationDateKst!);
   const checked=today.locator('.duty-free-day-basis time');
   await expect(checked).toBeVisible();
   await expect(checked).toHaveAttribute('datetime',expected);
   await expect(panel.locator('summary .k-rate-time time')).toHaveAttribute('datetime',expected);
  }else{await expect(today).not.toHaveAttribute('data-state','VERIFIED');await expect(today).not.toContainText('1 USD =');}
 }else{await expect(today).not.toHaveAttribute('data-state','VERIFIED');}
 console.log('LIVE_FX_TODAY',JSON.stringify({httpStatus,text:await today.innerText(),state:await today.getAttribute('data-state')}));
 await panel.locator('.duty-free-rate-detail').screenshot({path:info.outputPath('live-exchange-today-390.png')});
});

test('live exchange ordinary desktop hover reads exact stored dates without click',async({page},info)=>{
 await page.setViewportSize({width:1280,height:900});const {panel,history,observed}=await openHistory(page,info);
 const {slider,position}=interaction(panel,history);await slider.scrollIntoViewIfNeeded();const bounds=(await slider.boundingBox())!;
 for(const i of [observed[0],observed.at(-1)!]){
  await page.mouse.move(bounds.x+bounds.width*position(i),bounds.y+bounds.height-16);
  await expect(history.observedDays===7?slider.getByRole('tooltip'):panel.locator('.duty-free-month-readout')).toHaveText(exact(history,i));await expect(slider.getByRole('tooltip')).toContainText(history.days[i].date.replaceAll('-', '/'));
  const tip=(await slider.getByRole('tooltip').boundingBox())!;expect(tip.x).toBeGreaterThanOrEqual(bounds.x-1);expect(tip.x+tip.width).toBeLessThanOrEqual(bounds.x+bounds.width+1);
 }
 await panel.locator('.duty-free-rate-detail').screenshot({path:info.outputPath('live-exchange-hover-1280.png')});
 await page.mouse.move(0,0);await expect(slider.getByRole('tooltip')).toHaveCount(0);
});

test.describe('live exchange native mobile touch',()=>{
 test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 test('close responds to a native tap before chart interaction',async({page},info)=>{
  const {panel}=await openPanel(page);await panel.locator('.duty-free-close').tap();
  await expect(panel.locator('.duty-free-rate-sources')).not.toHaveAttribute('open','');
  await panel.locator('.duty-free-rate-sources>summary').tap();await expect(panel.locator('.duty-free-rate-detail')).toBeVisible();
  await panel.locator('.duty-free-close').tap();await expect(panel.locator('.duty-free-rate-sources')).not.toHaveAttribute('open','');
  await page.screenshot({path:info.outputPath('live-exchange-close-repeated-390.png')});
 });
 test('tap and drag retain exact stored date and amount',async({page,context},info)=>{
  const {panel,history,observed}=await openHistory(page,info);const {slider,position,verifyTouch}=interaction(panel,history);await slider.scrollIntoViewIfNeeded();const bounds=(await slider.boundingBox())!,y=bounds.y+bounds.height/2,x=(i:number)=>bounds.x+bounds.width*position(i);
  await page.touchscreen.tap(x(observed[0]),y);await verifyTouch(observed[0]);
  const end=observed.at(-1)!,cdp=await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x(observed[0]),y}]});
  // Pace a real swipe. Chromium suppresses the following click after an instantaneous
  // CDP drag even on minimal HTML; this is input timing, not a close retry or fallback.
  for(let i=observed[0]+1;i<=end;i++){await page.waitForTimeout(100);await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x(i),y}]});}
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await verifyTouch(end);
  await panel.locator('.duty-free-rate-detail').screenshot({path:info.outputPath('live-exchange-touch-390.png')});

  await panel.locator('.duty-free-close').tap();await expect(panel.locator('.duty-free-rate-sources')).not.toHaveAttribute('open','');
 });
});
