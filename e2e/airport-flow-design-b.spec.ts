import {test,expect,type Page} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};
// The overview deliberately refuses to label a historical selection as live.
// Match the server's actual KST date; freeze time only within that same day.
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),at=date+'T01:00:00Z';
async function data(page:Page,raw='17',fresh=true){
 await page.clock.setFixedTime(new Date(at));
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:{...summary,todayKst:date,serviceDateKst:date,dayRelation:'TODAY',generatedAt:at,airport:{...summary.airport,serviceDateKst:date,congestion:[{terminal:'T2',zone:'DG1_A',waitTimeMinutes:Number.parseInt(raw),waitTimeRaw:raw,observedAt:fresh?at:date+'T00:00:00Z',freshness:fresh?'LIVE':'STALE'}]}}}));
 await page.route('**/api/live/flights*',r=>r.fulfill({json:flights}));
 await page.route('**/api/live/airport-months*',r=>r.fulfill({json:months}));
}
for(const width of [320,390,430,600,601,700,701,1440])test(`B phone and approved desktop wait keep real values and links ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});await data(page);
 await page.goto('/ko?date='+date);
 const flow=page.getByRole('region',{name:'주목할 공항 흐름',exact:true}),wait=page.locator('.k-waits .checkpoint-ranking a[title="10:00 관측"]').first();
 await expect(wait.locator('.checkpoint-code')).toHaveText('1A');
 await expect(wait.locator('b')).toHaveText('17분');
 await expect(wait).toHaveAttribute('href',/#airport-checkpoints-title$/);
 await expect(wait).toHaveAccessibleName(/T2 .*1A · 17분 · 10:00 관측/);
 await expect(flow.getByTestId('glance-key-wait')).toHaveCount(0);
 await expect(flow.getByTestId('glance-key-upcoming')).toHaveAttribute('href',/#airport-departure-model-slot$/);
 await expect(flow.locator('.staff-brief-grid>section')).toHaveCount(2);
 const waitNumber=wait.locator('b');
 for(const card of await flow.locator(':scope>a').all()){
  const bounds=(await card.boundingBox())!,title=(await card.locator('.airport-flow-item-title').boundingBox())!;
  await expect(card.locator('.kt-flow-icon')).toBeVisible();
  await expect(card).toHaveCSS('background-color','rgb(245, 247, 251)');
  expect(title.x).toBeCloseTo(bounds.x+62,1);
  const value=(await card.locator('strong').boundingBox())!;
  expect(value.x).toBeCloseTo(title.x,1);
  expect(value.width).toBeGreaterThanOrEqual(bounds.width-80);
  expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 }
 const number=(await waitNumber.boundingBox())!,location=(await wait.locator('.checkpoint-code').boundingBox())!;
 if(width<=820){
  expect(number.y).toBeGreaterThan(location.y);
  expect(number.x+number.width/2).toBeCloseTo(location.x+location.width/2,0);
  const line=page.locator('.k-waits .checkpoint-line[data-layout=T2]');
  await expect(line.locator('li')).toHaveCount(8);
  const boxes=await line.locator('li').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().left));
  expect(boxes[0]).toBeGreaterThan(boxes[1]);
  expect(await line.locator('li').evaluateAll(ns=>new Set(ns.map(n=>n.getBoundingClientRect().y)).size)).toBe(1);
  await expect(line.locator('i')).toHaveCount(0);
  const codes=await line.locator('.checkpoint-code').evaluateAll(ns=>ns.map(n=>n.getBoundingClientRect().toJSON()));
  expect(codes.every((c,i)=>!i||Math.abs(c.right-codes[i-1].left)<1)).toBe(true);
 }else{
  expect(Math.abs((number.y+number.height/2)-(location.y+location.height/2))).toBeLessThan(3);
  expect(number.x).toBeGreaterThan(location.x+location.width);
 }
 {
  const cards=flow.locator('.staff-brief-grid>section');
  for(const card of await flow.locator(':scope>a').all()){
   await expect(card.locator('h3')).toBeVisible();await expect(card.locator('strong')).toBeVisible();
   await expect(card.locator(':scope>small')).toBeVisible();await expect(card).toHaveAttribute('href',/^\/ko\//);
  }
  await expect(flow.locator('.staff-brief-heading')).toContainText('출발편');await expect(flow.locator('.staff-brief-heading')).toContainText('수집');
  await expect(cards.first().getByRole('link')).toHaveAttribute('href',new RegExp(`/ko/airport\\?date=${date}`));
  await expect(cards.nth(1).getByRole('link',{name:'국가별 흐름·휴일 맥락 ↗'})).toHaveAttribute('href',new RegExp(`/ko/airport-countries\\?date=${date}`));
  if(width>960){const first=(await cards.first().boundingBox())!,second=(await cards.nth(1).boundingBox())!;expect(first.width).toBeCloseTo(second.width,1);expect(first.y).toBeCloseTo(second.y,1);}
  else {const first=(await cards.first().boundingBox())!,second=(await cards.nth(1).boundingBox())!;expect(second.y).toBeGreaterThan(first.y+first.height);}
 }
 await wait.focus();await expect(wait).toBeFocused();await expect(wait).toHaveCSS('outline-style','solid');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await flow.getByRole('heading',{name:'주목할 공항 흐름',exact:true}).click();
 await page.mouse.move(0,0);
 await flow.screenshot({path:info.outputPath(`airport-flow-${width}.png`),style:".topbar,.bottom-nav{visibility:hidden!important}"});
});
for(const [raw,fresh] of [['60+',true],['0',true],['17',false]] as const)test(`wait truth survives B layout: ${raw} fresh=${fresh}`,async({page})=>{
 await page.setViewportSize({width:390,height:1000});await data(page,raw,fresh);await page.goto('/ko?date='+date);
 const wait=page.getByRole('region',{name:'주목할 공항 흐름',exact:true}).getByTestId('glance-key-wait');
 if(fresh&&raw!=='0')await expect(page.locator('.k-waits .checkpoint-line [title="10:00 관측"] b')).toHaveText(raw+'분');
 else if(raw==='0'){await expect(wait.locator('.flow-wait-number')).toHaveCount(0);await expect(wait).not.toContainText('17');}
 else {await expect(wait.locator('.flow-wait-number')).toHaveCount(0);await expect(wait).not.toContainText('17');}
});

for(const width of [601,1440])test(`desktop cards preserve forced-colors contrast ${width}`,async({page})=>{
 await page.setViewportSize({width,height:1000});await page.emulateMedia({forcedColors:'active'});await data(page);await page.goto('/ko?date='+date);
 const flow=page.getByRole('region',{name:'주목할 공항 흐름',exact:true}),wait=page.locator('.k-waits .checkpoint-ranking a[title="10:00 관측"]').first();
 await expect(wait.locator('b')).toHaveText('17분');
 const titles=flow.locator('.airport-flow-item-title');
 await expect.poll(()=>titles.evaluateAll(nodes=>nodes.length>0&&nodes.every(n=>getComputedStyle(n).color==='rgb(0, 0, 0)'))).toBe(true);
 await wait.focus();await expect(wait).toBeFocused();await expect(wait).toHaveCSS('outline-style','solid');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

for(const width of [320,390,1440])test('checkpoint positions stay fixed with gaps and tied waits '+width,async({page})=>{
 await page.setViewportSize({width,height:980});
 await data(page);
 const congestion=[['DG1_B','44'],['DG2_D','60+'],['DG1_A','60+'],['DG1_C','45'],['DG2_A','46']].map(([zone,waitTimeRaw])=>({
  terminal:'T2',zone,waitTimeRaw,waitTimeMinutes:Number.parseInt(waitTimeRaw),waitingCount:115,observedAt:at,freshness:'LIVE'
 }));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:{...summary,todayKst:date,serviceDateKst:date,dayRelation:'TODAY',generatedAt:at,airport:{...summary.airport,serviceDateKst:date,congestion}}}));
 congestion.push({terminal:'T2',zone:'DG2_C',waitTimeRaw:'55',waitTimeMinutes:55,waitingCount:200,observedAt:date+'T00:00:00Z',freshness:'STALE'});
 await page.goto('/ko/airport?terminal=T2&date='+date);
 await expect(page.locator('#wait-times .wait-alert-count')).toHaveText('45분 이상 4곳');
 const line=page.locator('#wait-times .checkpoint-line[data-layout=T2]');
 await expect(line.locator('.checkpoint-code')).toHaveText(['1A','1B','1C','1D','2A','2B','2C','2D']);
 await expect(line.locator('b')).toHaveText(['60+분','44분','45분','—','46분','—','—','60+분']);
 await expect(line.locator('[data-longest=true]')).toHaveCount(2);
 const red='rgb(185, 31, 56)';
 await expect(line.locator('[data-wait-alert] b')).toHaveText(['60+분','45분','46분','60+분']);
 for(const label of await line.locator('[data-wait-alert] :is(.checkpoint-code,b,small)').all())await expect(label).toHaveCSS('color',red);
 await expect(line.locator('b').nth(1)).not.toHaveCSS('color',red);
 const items=await line.locator('li').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
 expect(items[0].x).toBeGreaterThan(items[1].x);
 expect(items[0].y).toEqual(items[3].y);
 expect(items[4].x).toBeGreaterThan(items[7].x);
 expect(items.every((slot,i)=>slot.y===items[0].y&&(!i||slot.x<items[i-1].x))).toBe(true);
 await expect(line.locator('i')).toHaveCount(0);
 expect(await line.evaluate(el=>el.querySelector('li')!.getBoundingClientRect().right<=el.getBoundingClientRect().right+1)).toBe(true);
 if(width>=390)expect(await line.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.goto('/ko?terminal=T2&date='+date);
 const home=page.locator('.k-waits .checkpoint-ranking');
 await expect(home.locator('[data-wait-alert] b')).toHaveCount(4);
 await expect(home.locator('[data-wait-alert] b').first()).toHaveCSS('color',red);
 if(width===390){
  await page.locator('.k-quick').getByRole('link',{name:'매장·시설'}).click();
  await expect(page.locator('.airport-context-nav [aria-current=page]')).toHaveText('매장·시설');
  await expect(page).toHaveURL(/terminal=T2/);
 }
});
