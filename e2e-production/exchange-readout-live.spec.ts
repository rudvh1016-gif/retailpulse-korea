import {confirmInitialRate} from './exchange-evidence';
import {test,expect,type Page,type TestInfo} from '@playwright/test';
import {dutyFreeDatedPresentation,kstExchangeDate,validDutyFreeSnapshot} from '../lib/duty-free-exchange';
import {validDutyFreeRecent,type DutyFreeRecent} from '../lib/duty-free-recent';

// Real public reads only: no fixtures, mocked responses, clock changes or provider requests.
async function openPanel(page:Page,checkInitial=false){
 const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/live/duty-free-exchange');
 const documentResponse=await page.goto('/ko/airport');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const received=await response;
 let snapshot:unknown=await received.json().catch(()=>null);
 if(checkInitial&&documentResponse?.ok()&&received.ok()){
  // Inspect the original document before client hydration, with no additional page load.
  const initialAt=await page.evaluate(html=>{
   const original=new DOMParser().parseFromString(html,'text/html');
   return original.querySelector('[data-rate-day="today"][data-state="VERIFIED"] .duty-free-day-basis time')?.getAttribute('datetime')??null;
  },await documentResponse.text());
  snapshot=await confirmInitialRate(snapshot,initialAt,Date.now(),async()=>{
   const fresh=await page.request.get('/api/live/duty-free-exchange',{
    params:{visual_check:String(Date.now())},headers:{'Cache-Control':'no-cache'},maxRedirects:0,timeout:12000
   });
   expect(fresh.ok()).toBe(true);
   return fresh.json();
  });
 }
 const panel=page.getByTestId('airport-duty-free-exchange');await panel.locator('.duty-free-rate-sources>summary').click();
 await expect(panel.locator('[data-rate-day="today"]')).toBeVisible();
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
  await expect(prior.locator(`time[datetime="${last.serviceDateKst}"]`)).toHaveText(last.serviceDateKst);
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
 return {panel,snapshot,httpStatus:received.status()};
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
 await expect(panel.locator('figcaption')).toContainText(`${history.start} ~ ${history.end} KST`);
 const observed=history.days.flatMap((day,index)=>day.krwPerUsd===null?[]:[index]);
 if(!observed.length){
  await expect(panel.locator('.duty-free-monthly [role="status"]')).toHaveText('자료 없음');
  await panel.locator('.duty-free-rate-detail').screenshot({path:info.outputPath('live-exchange-no-observations.png')});
  test.skip(true,'Live history has no verified observations; value interaction is not verified.');
 }
 console.log('LIVE_FX_HISTORY',JSON.stringify({asOfDateKst:history.asOfDateKst,start:history.start,end:history.end,observedDays:history.observedDays,days:history.days}));
 return {panel,history,observed};
}
const exact=(data:DutyFreeRecent,i:number)=>`${data.days[i].date} · ${new Intl.NumberFormat('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(data.days[i].krwPerUsd!)} KRW / USD`;

test('live exchange summary shows only genuine today evidence',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});const {panel,snapshot,httpStatus}=await openPanel(page,true);
 const today=panel.locator('[data-rate-day="today"]');
 if(httpStatus===200&&validDutyFreeSnapshot(snapshot)){
  const current=dutyFreeDatedPresentation(snapshot,Date.now()).find(row=>row.current);
  if(current){
   await expect(today).toHaveAttribute('data-rate-date',current.serviceDateKst);await expect(today).toHaveAttribute('data-state','VERIFIED');
   await expect(today).toContainText(new Intl.NumberFormat('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(current.krwPerUnit));
   await expect(today.locator(`time[datetime="${current.verifiedAt}"]`)).toBeVisible();
  }else{await expect(today).not.toHaveAttribute('data-state','VERIFIED');await expect(today).not.toContainText('1 USD =');}
 }else{await expect(today).not.toHaveAttribute('data-state','VERIFIED');}
 console.log('LIVE_FX_TODAY',JSON.stringify({httpStatus,text:await today.innerText(),state:await today.getAttribute('data-state')}));
 await panel.locator('.duty-free-rate-detail').screenshot({path:info.outputPath('live-exchange-today-390.png')});
});

test('live exchange ordinary desktop hover reads exact stored dates without click',async({page},info)=>{
 await page.setViewportSize({width:1280,height:900});const {panel,history,observed}=await openHistory(page,info);
 const slider=panel.getByRole('slider');await slider.scrollIntoViewIfNeeded();const bounds=(await slider.boundingBox())!;
 for(const i of [observed[0],observed.at(-1)!]){
  await page.mouse.move(bounds.x+bounds.width*(48+i*256/6)/332,bounds.y+bounds.height-16);
  await expect(panel.locator('.duty-free-month-readout')).toHaveText(exact(history,i));await expect(slider.getByRole('tooltip')).toContainText(history.days[i].date);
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
  const {panel,history,observed}=await openHistory(page,info);const slider=panel.getByRole('slider');await slider.scrollIntoViewIfNeeded();const bounds=(await slider.boundingBox())!,y=bounds.y+bounds.height/2,x=(i:number)=>bounds.x+bounds.width*(48+i*256/6)/332;
  await page.touchscreen.tap(x(observed[0]),y);await expect(panel.locator('.duty-free-month-readout')).toHaveText(exact(history,observed[0]));
  const end=observed.at(-1)!,cdp=await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x(observed[0]),y}]});
  // Pace a real swipe. Chromium suppresses the following click after an instantaneous
  // CDP drag even on minimal HTML; this is input timing, not a close retry or fallback.
  for(let i=observed[0]+1;i<=end;i++){await page.waitForTimeout(100);await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x(i),y}]});}
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await expect(panel.locator('.duty-free-month-readout')).toHaveText(exact(history,end));
  await panel.locator('.duty-free-rate-detail').screenshot({path:info.outputPath('live-exchange-touch-390.png')});

  await panel.locator('.duty-free-close').tap();await expect(panel.locator('.duty-free-rate-sources')).not.toHaveAttribute('open','');
 });
});
