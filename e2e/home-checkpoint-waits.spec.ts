import {test,expect} from '@playwright/test';
import {SUMMARY_FIXTURE} from './summary-fixture';
for(const width of [320,390,1440])for(const reduced of [false,true])test(`home checkpoint observations preserve meaning ${width} reduced=${reduced}`,async({page})=>{
 const summary=structuredClone(SUMMARY_FIXTURE),base=summary.airport.congestion.find(row=>row.terminal==='T2')!;
 summary.airport.congestion=[{...base,terminal:'T2',zone:'DG1_A',waitTimeMinutes:60,waitTimeRaw:'60+',freshness:'LIVE'},
  {...base,terminal:'T2',zone:'DG1_B',waitTimeMinutes:45,waitTimeRaw:'45',freshness:'STALE'},
  {...base,terminal:'T2',zone:'DG1_C',waitTimeMinutes:0,waitTimeRaw:'0',freshness:'LIVE'},
  {...base,terminal:'T1',zone:'DG2_E',waitTimeMinutes:60,waitTimeRaw:'60+',freshness:'LIVE'}];
 await page.clock.setFixedTime(new Date(summary.generatedAt));await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
 const calls:string[]=[];page.on('request',r=>{if(r.url().includes('/api/'))calls.push(new URL(r.url()).pathname);});
 await page.route('**/api/**',route=>route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',route=>route.fulfill({json:summary}));
 await page.goto('/ko',{waitUntil:'domcontentloaded'});
 const section=page.locator('.glance-stage .k-waits .home-checkpoint-details');await section.scrollIntoViewIfNeeded();
 await expect(page.locator('.kt-terminal,.kt-wait-list,.home-checkpoint-waits')).toHaveCount(0);
 await expect(page.locator('.k-waits .checkpoint-ranking [data-wait-alert] b')).toHaveText(['60+분','60+분']);
 await expect(section.locator('.kt-diagrams')).not.toHaveAttribute('open','');
 await section.locator('.kt-diagrams>summary').click();
 await expect(page.getByRole('heading',{name:'현재 출국장',exact:true})).toHaveCount(0);
 await expect(section.locator('figure[data-testid=checkpoint-schematic]')).toHaveCount(2);
 await expect(page.locator('#focus-country-trends')).toHaveCount(0);
 const t2=section.locator('figure[data-terminal=T2]');
 await expect(t2.locator('[data-checkpoint="1A"]')).toHaveAttribute('data-wait-level','very-busy');
 await expect(t2.locator('[data-checkpoint="1A"]')).toContainText('매우 혼잡');
 await expect(t2.locator('[data-checkpoint="1A"]')).toHaveCSS('color','rgb(161, 45, 63)');
 await expect(t2.locator('[data-checkpoint="1B"]')).toHaveAttribute('data-state','stale');
 await expect(t2.locator('[data-checkpoint="1C"]')).toHaveAttribute('data-state','zero');
 await expect(t2.locator('[data-checkpoint="2D"]')).toHaveAttribute('data-state','missing');
 await expect(section.locator('figure[data-terminal=T1] .checkpoint-schematic-basis').last()).toContainText('공식 혼잡 등급 아님');
 expect(calls.filter(path=>path==='/api/live/summary').length).toBeLessThanOrEqual(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 if(reduced)expect(await section.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length)).toBe(0);
 await section.screenshot({path:`test-results/home-checkpoint-${width}-${reduced}.png`});
});

for(const width of [390,1440])test(`home checkpoint waits follow the selected terminal and restore it ${width}`,async({page})=>{
 await page.setViewportSize({width,height:1000});await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
 await page.route('**/api/**',route=>route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',route=>route.fulfill({json:SUMMARY_FIXTURE}));
 await page.goto('/ko?insight=briefing&terminal=T2',{waitUntil:'domcontentloaded'});
 await expect(page.locator(".app")).toHaveAttribute("data-hydrated","true");
 await page.locator('#airport-insight-tab-overview').click();
 const section=page.locator('.glance-stage .k-waits .home-checkpoint-details');
 const showChart=async()=>{
  await section.locator('.kt-diagrams>summary').waitFor();
  if(!await section.locator('.kt-diagrams').evaluate(el=>el.hasAttribute('open')))await section.locator('.kt-diagrams>summary').click();
 };
 const controls=page.locator('.k-home .k-tabs');
 const schematics=section.locator('figure[data-testid=checkpoint-schematic]');
 await section.scrollIntoViewIfNeeded();await showChart();
 await expect(schematics).toHaveCount(1);await expect(schematics).toHaveAttribute('data-terminal','T2');
 await controls.getByRole('button',{name:'T1',exact:true}).click();await section.scrollIntoViewIfNeeded();await showChart();
 await expect(schematics).toHaveCount(1);await expect(schematics).toHaveAttribute('data-terminal','T1');
 await controls.getByRole('button',{name:'탑승동',exact:true}).click();await section.scrollIntoViewIfNeeded();await showChart();
 await expect(schematics).toHaveCount(1);await expect(schematics).toHaveAttribute('data-terminal','T1');
 await controls.getByRole('button',{name:'전체',exact:true}).click();await section.scrollIntoViewIfNeeded();await showChart();await expect(schematics).toHaveCount(2);
 await controls.getByRole('button',{name:'T2',exact:true}).click();await section.scrollIntoViewIfNeeded();await showChart();
 await expect(schematics).toHaveCount(1);await expect(schematics).toHaveAttribute('data-terminal','T2');
 // A bare home URL restores the device choice, whereas an explicit URL wins.
 await page.goto('/ko');await section.scrollIntoViewIfNeeded();await showChart();
 await expect(schematics).toHaveCount(1);await expect(schematics).toHaveAttribute('data-terminal','T2');
 await page.goto('/ko?terminal=T1');await section.scrollIntoViewIfNeeded();await showChart();
 await expect(schematics).toHaveCount(1);await expect(schematics).toHaveAttribute('data-terminal','T1');
 await page.goBack();await section.scrollIntoViewIfNeeded();await showChart();
 await expect(schematics).toHaveCount(1);await expect(schematics).toHaveAttribute('data-terminal','T2');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('home uses terminal-specific official links and does not invent a missing observation clock',async({page})=>{
 const summary=structuredClone(SUMMARY_FIXTURE);
 const stamp=new Date(Date.parse(summary.generatedAt)-21*60_000).toISOString();
 const base=summary.airport.congestion[0];
 summary.airport.congestion=[{...base,terminal:'T1',zone:'DG2_E',observedAt:stamp,freshness:'STALE'}];
 await page.clock.setFixedTime(new Date(summary.generatedAt));
 await page.route('**/api/**',route=>route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',route=>route.fulfill({json:summary}));
 await page.goto('/ko');
 const rows=page.getByTestId('home-checkpoint-official-fallback');
 const t1=rows.filter({has:page.getByRole('link',{name:/T1 공식 실시간 대기/})});
 const t2=rows.filter({has:page.getByRole('link',{name:/T2 공식 실시간 대기/})});
 await expect(t1.locator('time')).toHaveAttribute('datetime',stamp);
 await expect(t1.getByRole('link')).toHaveAttribute('href','https://www.airport.kr/ap_ko/6651/subview.do');
 await expect(t2).toContainText('관측 시각 미확인');
 await expect(t2.locator('time')).toHaveCount(0);
 await expect(t2.getByRole('link')).toHaveAttribute('href','https://business.airport.kr/ap_ko/6652/subview.do');
});

test('old 2A warning disappears independently of 2B on mobile',async({page})=>{
 const summary=structuredClone(SUMMARY_FIXTURE),base=summary.airport.congestion.find(r=>r.terminal==='T2')!;
 const now=Date.parse(summary.generatedAt);
 summary.airport.congestion=['59','7'].map((raw,i)=>({...base,zone:i?'DG2_B':'DG2_A',
  observedAt:new Date(now-(i?1:15)*60000).toISOString(),waitTimeMinutes:Number(raw),waitTimeRaw:raw}));
 await page.clock.setFixedTime(new Date(now));
 await page.setViewportSize({width:320,height:900});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{}}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:summary}));
 await page.goto('/ko',{waitUntil:'domcontentloaded'});
 const table=page.locator('.k-waits .checkpoint-ranking');
 await expect(table).toContainText('2A 재확인 중');
 await expect(table).toContainText('7분');
 await expect(table).not.toContainText('59분');
 await expect(table.locator('[data-wait-alert]')).toHaveCount(0);
});
