import { showDateChoices } from '../e2e/date-selection';
import { test, expect } from '@playwright/test';
import { airportDateGapPx } from '../scripts/airport-control-spacing.mjs';
import { PREFERENCE_KEY } from '../lib/personal-briefing';
import { expectAirportOnly } from '../e2e/airport-only-fixture';

// Uses public Production responses and local preferences only; sends no feedback.
for (const width of [360, 390]) test(`personalization and chart repair on Production ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  await page.goto('/ko');
  await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
  // Detail/date/chart contracts belong to the explicit airport route.
  await page.goto('/ko/airport');
  await expect(page.getByTestId('personal-onboarding')).toHaveCount(0);
  await expect(page.locator('.airport-today')).toBeVisible();
  await expect(page.getByTestId('area-demand-card')).toHaveCount(0);
  // This check visits with usage analytics switched off (playwright.production.config.ts),
  // so the Google tag staying out is the live 더보기 switch holding.
  await expect(page.locator('script[data-koretail-analytics]')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath(`public-${width}.png`) });
  await expect(page.getByRole('button',{name:'내 브리핑 설정',exact:true})).toHaveCount(0);
  await expect(page.getByTestId('personal-briefing')).toHaveCount(0);
  const stored=JSON.stringify({version:1,role:'manager',location:'airport',terminal:'T2',interests:['passengers','crowding'],day:'today',analytics:false});
  await page.evaluate(({key,stored})=>localStorage.setItem(key,stored),{key:PREFERENCE_KEY,stored});
  await page.reload();
  await expect(page.locator('.airport-current-brief')).toBeVisible();
  expect(await page.evaluate(key=>localStorage.getItem(key),PREFERENCE_KEY)).toBe(stored);
  await expect(page.getByTestId('personal-briefing')).toHaveCount(0);
  // The lazy departure map also has date-nav-shortcuts. Scope the home date
  // controls so mounting its time presets cannot retarget .last() mid-check.
  await showDateChoices(page);
  const dateButtons = page.locator('.airport-date-reserved .date-nav-shortcuts button');
  await expect(dateButtons).toHaveCount(3);
  await expect(dateButtons.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.airport-date-reserved .date-nav-shortcuts')).toHaveCSS('border-top-width', '0px');
  await expect(page.locator('.airport-date-reserved .date-nav-shortcuts')).toHaveCSS('gap', airportDateGapPx(width));
  for(const control of await dateButtons.all()){
    await expect(control).toHaveCSS('border-top-width','0px');
    await expect(control).toHaveAccessibleName(/.+/);
    // The approved day rail keeps a generous 56px touch target.
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(56);
    await expect(control).toHaveAccessibleDescription(await control.locator('time').innerText());
  }
  await dateButtons.last().focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(dateButtons.last()).toBeFocused();
  expect(await dateButtons.last().evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await dateButtons.last().press('Enter');
  await expect(dateButtons.last()).toHaveAttribute('aria-pressed', 'true');
  await dateButtons.nth(1).press('Space');
  await expect(dateButtons.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({path:info.outputPath(`airport-home-${width}.png`)});
  const chart = page.locator('.airport-hero .airport-flow');
  await expect(chart).toBeVisible();
  await expect(chart.locator('.airport-flow-band').first()).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await chart.screenshot({ path: info.outputPath(`chart-panel-${width}.png`) });
  // The same header remains below the real browser-provided inset while scrolling.
  await expect(page.locator('.site-header')).toHaveCSS('position', 'sticky');
  const inset = await page.locator('.site-header').evaluate(el => parseFloat(getComputedStyle(el).paddingTop));
  expect((await page.locator('.brand').boundingBox())!.y).toBeGreaterThanOrEqual(inset);
  const picker = page.locator('.airport-date-reserved .date-nav');
  const today = await picker.getAttribute('data-selected-date');
  expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  for (const index of [0, 2]) {
    const button = dateButtons.nth(index);
    const date = await button.locator('time').getAttribute('datetime');
    expect(date, 'each shortcut identifies its service date').not.toBeNull();
    await button.click();
    await expect(picker).not.toHaveAttribute('data-selected-date',today!);
    await expect(picker).toHaveAttribute('data-selected-date',date!);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
  await dateButtons.nth(1).click();
  await expect(picker).toHaveAttribute('data-selected-date',today!);
  await expect(dateButtons.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/ko/hongdae');
  await expectAirportOnly(page, 'ko');
  await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
  await expect(page.locator('script[data-koretail-analytics]')).toHaveCount(0);
});

// One scope row above five equal sections. Dates expand only on demand.
for (const width of [320, 360, 390, 430, 600, 1440]) test(`production airport menu spacing contract ${width}`, async ({page}, info) => {
  await page.setViewportSize({width, height:900});
  await page.goto('/ko/airport');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await expect(page.locator('.airport-view .airport-menu-label')).toHaveCount(2);
  const phone = width <= 600;
  const dateToggle=page.locator('.kt-date-filter > button');
  await expect(dateToggle).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('.airport-date-reserved .date-nav')).toBeHidden();
  expect((await dateToggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  for (const [selector, count] of [['#airport-data-flow',4],['.airport-context-nav',5]] as const) {
    const terminal = selector === '#airport-data-flow';
    const row = page.locator(selector);
    const inset = terminal ? 0 : 4;
    const gap = 0;
    await expect(row).toHaveCSS('display','grid');
    await expect(row).toHaveCSS('gap','0px');
    const buttons=row.locator(':scope > button');
    await expect(buttons).toHaveCount(count);
    const geometry=await buttons.evaluateAll(nodes=>nodes.map(node=>{
      const box=node.getBoundingClientRect();
      return {left:box.left,right:box.right,width:box.width,height:box.height,clipped:node.scrollWidth>node.clientWidth};
    }));
    const box=(await row.boundingBox())!;
    const slot=(box.width-2*inset-(count-1)*gap)/count;
    expect(slot).toBeGreaterThanOrEqual(44);
    for(const box of geometry){
      expect(box.width).toBeCloseTo(slot,1);
      expect(box.height).toBeGreaterThanOrEqual(terminal?46:44);
      expect(box.clipped).toBe(false);
    }
    for(let i=1;i<geometry.length;i++)expect(geometry[i].left-geometry[i-1].right).toBeCloseTo(gap,1);
    for(const button of await buttons.all())await expect(button).toHaveCSS('text-align','center');
    expect(geometry[0].left).toBeCloseTo(box.x+inset,1);
    expect(geometry.at(-1)!.right).toBeCloseTo(box.x+box.width-inset,1);
  }
  await showDateChoices(page);
  await expect(dateToggle).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('.airport-date-reserved .date-nav-shortcuts')).toHaveCSS('gap',airportDateGapPx(width));
  const dateRow=page.locator('.airport-date-reserved .date-nav-shortcuts');
  await expect(dateRow).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(dateRow).toHaveCSS('display','grid');
  await expect(dateRow).toHaveCSS('border-bottom-width','1px');
  const dayButtons=dateRow.locator(':scope > button');
  await expect(dayButtons).toHaveCount(3);
  const dayGeometry=await dayButtons.evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return {left:box.left,right:box.right,width:box.width,height:box.height,clipped:node.scrollWidth>node.clientWidth};}));
  for(const box of dayGeometry){expect(box.width).toBeCloseTo(dayGeometry[0].width,1);expect(box.height).toBeGreaterThanOrEqual(56);expect(box.clipped).toBe(false);}
  for(let i=1;i<dayGeometry.length;i++)expect(dayGeometry[i].left-dayGeometry[i-1].right).toBeCloseTo(0,1);
  for(const button of await dayButtons.all()){await expect(button).toHaveCSS('text-align','center');await expect(button).toHaveAccessibleDescription(await button.locator('time').innerText());}
  const selected=dateRow.locator('button[aria-pressed=true]');
  expect(await selected.evaluate(node=>getComputedStyle(node,'::after').display)).toBe('block');
  expect(await selected.evaluate(node=>getComputedStyle(node,'::after').height)).toBe('2px');
  const dayBounds=(await dateRow.boundingBox())!;
  expect(dayGeometry[0].left).toBeCloseTo(dayBounds.x,1);expect(dayGeometry[2].right).toBeCloseTo(dayBounds.x+dayBounds.width,1);
  if(!phone)expect(dayBounds.width).toBeLessThanOrEqual(420);
  if(phone){
    const edge=await dateRow.evaluate(el=>({left:el.getBoundingClientRect().left,parent:el.parentElement!.getBoundingClientRect().left}));
    expect(edge.left).toBeCloseTo(edge.parent,1);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath(`production-menu-spacing-${width}.png`)});
});

for(const width of [320,360,390,430,600,700,1440]) test(`production glance compact terminal row ${width}`,async({page},info)=>{
  await page.setViewportSize({width,height:900});await page.goto('/ko');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await page.evaluate(()=>document.fonts.ready);
  const row=page.locator('.k-home .k-tabs'),buttons=row.locator('button');
  await expect(page.locator('.glance-controls')).toHaveCount(0);
  await expect(buttons).toHaveCount(4);const phone=width<=820;
  await expect(row).toHaveCSS('gap',phone?'0px':'15px');
  const geometry=await buttons.evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {left:b.left,right:b.right,height:b.height,width:b.width,clipped:node.scrollWidth>node.clientWidth};}));
  const bounds=(await row.boundingBox())!;
  expect(geometry[0].left).toBeCloseTo(bounds.x,1);
  for(const box of geometry){expect(box.height).toBeGreaterThanOrEqual(44);expect(box.width).toBeGreaterThanOrEqual(44);expect(box.clipped).toBe(false);}
  for(let i=1;i<geometry.length;i++)expect(geometry[i].left-geometry[i-1].right).toBeCloseTo(phone?0:15,1);
  expect(geometry[3].right).toBeLessThanOrEqual(bounds.x+bounds.width+1);
  for(const index of [3,0]){
    await buttons.nth(index).click();await expect(buttons.nth(index)).toHaveAttribute('aria-pressed','true');
    const rule=buttons.nth(index).locator('.glance-selection-rule');await expect(rule).toBeVisible();
    await expect(rule).toHaveCSS('height','2px');
    const line=(await rule.boundingBox())!,button=(await buttons.nth(index).boundingBox())!;
    expect(line.x+line.width/2).toBeCloseTo(button.x+button.width/2,1);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath(`production-glance-compact-${width}.png`)});
});
