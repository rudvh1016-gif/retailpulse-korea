import {expectDateSelection,showDateChoices} from './date-selection';
import { expect, test, type Page } from '@playwright/test';
import { SUMMARY_FIXTURE } from './summary-fixture';
import { PREFERENCE_KEY } from '../lib/personal-briefing';
import {holdPendingAirportStream} from './helpers/airport-stream-fixture';

// Airport's compact navigator mounts its unbounded date input only after the
// stored-date disclosure opens; it is not the retired always-visible area picker.
async function openAirportDateInput(page: Page) {
 await showDateChoices(page);
 const picker = page.locator('.airport-view .stored-date-picker');
 await expect(picker).toBeVisible();
 await expect(picker.locator('input[type=date]')).toHaveCount(0);
 const toggle = picker.locator(':scope > summary');
 expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 await toggle.focus();
 await toggle.press('Enter');
 await expect(picker).toHaveAttribute('open', '');
 const input = picker.locator('.date-nav-picker input[type=date]');
 await expect(input).toBeVisible();
 return input;
}

for (const width of [320, 360, 390, 430, 600, 1440]) for (const lang of ['ko', 'en', 'zh', 'ja'] as const) {
 test(`airport selector equal slots and date spacing ${lang} ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
  await page.route('**/api/live/summary*', async route => {
   const date = new URL(route.request().url()).searchParams.get('date') ?? SUMMARY_FIXTURE.todayKst;
   await route.fulfill({ json: { ...SUMMARY_FIXTURE, serviceDateKst: date, airport: { ...SUMMARY_FIXTURE.airport, serviceDateKst: date } } });
  });
  await page.goto(`/${lang}/airport`);
  await showDateChoices(page);
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated', 'true');
  if(lang==='zh'&&width===430)await holdPendingAirportStream(page);
  const airport=page.locator('.app[data-hydrated="true"] main');
  const groups = [
   airport.locator('#airport-data-flow'),
   airport.locator('.airport-context-nav'),
   airport.locator('.airport-date-reserved .date-nav-shortcuts'),
  ];
  for (const [index, group] of groups.entries()) {
   await expect(group).toBeVisible();
   const buttons = group.locator(':scope > button');
   await expect(buttons).toHaveCount([4, 5, 3][index]);
   const boxes = await buttons.evaluateAll(nodes => nodes.map(node => {
    const box = node.getBoundingClientRect();
    return { left: box.left, right: box.right, width: box.width, height: box.height, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
   }));
   expect(boxes).toHaveLength([4, 5, 3][index]);
   for (const box of boxes) expect(box.height).toBeGreaterThanOrEqual(44);
   if (width <= 600) {
    if (index < 2) {
     for (const box of boxes) {
      expect(box.width).toBeCloseTo(boxes[0].width, 1);
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1);
     }
     for (let i = 1; i < boxes.length; i++) expect(boxes[i].left - boxes[i - 1].right).toBeCloseTo(index === 0 && lang!=='ko' ? 5 : 0, 1);
     for (const button of await buttons.all()) await expect(button).toHaveCSS('text-align', index === 0 || lang === 'ko' ? 'center' : 'left');
    } else {
     for (let i = 1; i < boxes.length; i++) expect(boxes[i].left - boxes[i - 1].right).toBeCloseTo(0, 1);
    }
    const row = await group.boundingBox(), parent = await group.evaluate(node => {
     const rect = node.parentElement!.getBoundingClientRect();
     return { left: rect.left, width: rect.width };
    });
    expect(row!.width).toBeLessThanOrEqual(parent.width + 1);
    if (index < 2) {
     if(index===0 && lang==='ko'){
       const date=(await page.locator('.kt-date-filter>button').boundingBox())!;
       expect(row!.x+row!.width).toBeLessThan(date.x);
       expect(date.x+date.width).toBeCloseTo(parent.left+parent.width,1);
     } else expect(row!.width).toBeCloseTo(lang==='ko'?Math.min(parent.width,560):parent.width, 1);
     expect(row!.x).toBeCloseTo(parent.left, 1);
    } else {
     expect(row!.x).toBeCloseTo(parent.left, 1);
     // Day choices form a full-width, white-first rail on phones.
     await expect(group).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
     for(const button of await buttons.all()){
      await expect(button).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await expect(button).toHaveCSS('border-left-width','0px');
      await expect(button).toHaveCSS('border-right-width','0px');
     }
    }
   }
  }
  if (width <= 600) {
   const labels = airport.locator('.airport-view .airport-menu-label');
   await expect(labels).toHaveCount(2);
   if(lang==='ko'){
    await expect(groups[0]).toHaveAccessibleName('터미널');
    await expect(groups[1]).toHaveAccessibleName('공항 정보 구분');
    await expect(labels.first()).toHaveCSS('position','absolute');
    await expect(labels.last()).toHaveCSS('margin-top','8px');
   } else for (const label of await labels.all()) await expect(label).toHaveCSS('margin-top', '8px');
   await expect(groups[1]).toHaveCSS('min-height', lang==='ko'?'52px':'44px');
   await expect(airport.locator('.airport-date-reserved .date-nav')).toHaveCSS('padding-top', '4px');
   await expect(airport.locator('.airport-date-reserved .date-nav')).toHaveCSS('padding-bottom', '4px');
  } else {
   await expect(groups[1]).toHaveCSS('min-height', lang==='ko'?'52px':'54px');
   await expect(airport.locator('.airport-date-reserved .date-nav')).toHaveCSS('padding-top', '8px');
  }
  const terminal = groups[0].getByRole('tab', { name: 'T1', exact: true });
  await terminal.click(); await expect(terminal).toHaveAttribute('aria-selected', 'true');
  const days = groups[2].locator(':scope > button');
  await days.last().focus(); await page.keyboard.press('Enter');
  await expect(days.last()).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  if (lang === 'ko') await page.screenshot({ path: info.outputPath(`airport-selector-spacing-${width}.png`) });
 });
}
for (const width of [375,390,430,1280]) for (const lang of ['ko','en','zh','ja']) {
 test(`date controls preserve selection and touch targets at ${lang} ${width}`, async ({ page }, info) => {
  await page.setViewportSize({width,height:900});
  // A foreign, deliberately wrong device date must not change server-day labels.
  await page.clock.setFixedTime(new Date('2030-01-01T00:00:00Z'));
  const dates:string[]=[];
  await page.route('**/api/live/summary*',async route=>{
   const date=new URL(route.request().url()).searchParams.get('date')??SUMMARY_FIXTURE.todayKst;
   dates.push(date);
   await route.fulfill({json:{...SUMMARY_FIXTURE,serviceDateKst:date,airport:{...SUMMARY_FIXTURE.airport,serviceDateKst:date}}});
  });
  await page.goto(`/${lang}/airport`);
  await showDateChoices(page);
  const buttons=page.locator('.date-nav-shortcuts button');
  await expect(buttons).toHaveCount(3);
  await expect(buttons.nth(1)).toHaveAttribute('aria-pressed','true');
  await expect(buttons.nth(1).locator('time')).toHaveAttribute('datetime','2026-08-31');
  for (const button of await buttons.all()) {
   expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
   await expect(button).toHaveCSS('border-top-width','0px');
  }
  const selectedColor=await buttons.nth(1).evaluate(el=>getComputedStyle(el).backgroundColor);
  expect(selectedColor).not.toBe('rgb(255, 255, 255)');
  // Airport uses a transparent text rail with a bottom hairline and a selected
  // underline, rather than the former area's bordered white date tile.
  const rail = page.locator('.airport-date-reserved .date-nav-shortcuts');
  await expect(rail).toHaveCSS('border-top-width','0px');
  await expect(rail).toHaveCSS('border-bottom-width','1px');
  await expect(rail).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  expect(await buttons.nth(1).evaluate(el => getComputedStyle(el, '::after').height)).toBe('2px');
  await expect(buttons.nth(0)).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await buttons.nth(1).press('Tab');
  await expect(buttons.nth(2)).toBeFocused();
  expect(await buttons.nth(2).evaluate(el=>getComputedStyle(el).outlineStyle)).not.toBe('none');
  await buttons.nth(2).press('Enter');
  await expectDateSelection(page, '2026-09-01');
  await expect(buttons.nth(2)).toHaveAttribute('aria-pressed','true');
  await buttons.nth(1).click();
  await expectDateSelection(page, '2026-08-31');
  const input = await openAirportDateInput(page);
  await input.fill('2026-08-30');
  await expectDateSelection(page, '2026-08-30');
  await expect(buttons.nth(0)).toHaveAttribute('aria-pressed','true');
  expect(dates).toContain('2026-09-01');
  expect(dates).toContain('2026-08-30');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(lang==='ko')await page.screenshot({path:info.outputPath(`date-public-${width}.png`)});
  await page.evaluate(key=>localStorage.setItem(key,JSON.stringify({version:1,role:'manager',location:'myeongdong',terminal:'T2',interests:['weather'],day:'today',selectedDays:['today','yesterday','tomorrow'],analytics:false})),PREFERENCE_KEY);
  await page.goto(`/${lang}`);
  await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
  await page.locator(`:is(.top-nav,.bottom-nav) a[href="/${lang}/airport"]:visible`).click();
  // Root is glance; retain the detailed airport date and touch-target checks after navigation.
  await showDateChoices(page);
  const personal=page.locator('.date-nav-shortcuts button');
  await expect(personal).toHaveCount(3);
  expect((await personal.first().boundingBox())!.height).toBeGreaterThanOrEqual(46);
  expect((await personal.first().boundingBox())!.height).toBeGreaterThanOrEqual(56);
  await personal.last().focus();await personal.last().press('Space');
  await expect(personal.last()).toHaveAttribute('aria-pressed','true');
  await expectDateSelection(page, '2026-09-01');
  await expect(page.getByTestId('personal-briefing')).toHaveCount(0);
  expect(JSON.parse((await page.evaluate(key=>localStorage.getItem(key),PREFERENCE_KEY))!)).toMatchObject({terminal:'T2',interests:['weather']});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(lang==='ko')await page.screenshot({path:info.outputPath(`date-personal-${width}.png`)});
 });
}

test('typing a year in the free picker requests only the finished date and adds one history entry', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const dates: string[] = [];
  await page.route('**/api/live/summary*', async route => {
    const date = new URL(route.request().url()).searchParams.get('date') ?? SUMMARY_FIXTURE.todayKst;
    dates.push(date);
    await route.fulfill({ json: { ...SUMMARY_FIXTURE, serviceDateKst: date, airport: { ...SUMMARY_FIXTURE.airport, serviceDateKst: date } } });
  });
  await page.goto('/ko/airport');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated', 'true');
  const input = await openAirportDateInput(page);
  await expect(input).toHaveValue(SUMMARY_FIXTURE.todayKst);
  // The picker stays unbounded: older stored dates are never blocked.
  await expect(input).not.toHaveAttribute('min');
  await expect(input).not.toHaveAttribute('max');
  const before = dates.length, history = await page.evaluate(() => window.history.length);
  // Chromium commits 0002, 0020 and 0202 while the year is being typed.
  await input.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('2025', { delay: 50 });
  const target = `2025${SUMMARY_FIXTURE.todayKst.slice(4)}`;
  await expect(input).toHaveValue(target);
  await expect(page).toHaveURL(new RegExp(`date=${target}`));
  await expect.poll(() => dates.slice(before)).toEqual([target]);
  expect(await page.evaluate(() => window.history.length)).toBe(history + 1);
});

test('typing a two-digit day or month requests only the finished date, once each', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const dates: string[] = [];
  await page.route('**/api/live/summary*', async route => {
    const date = new URL(route.request().url()).searchParams.get('date') ?? SUMMARY_FIXTURE.todayKst;
    dates.push(date);
    await route.fulfill({ json: { ...SUMMARY_FIXTURE, serviceDateKst: date, airport: { ...SUMMARY_FIXTURE.airport, serviceDateKst: date } } });
  });
  await page.goto('/ko/airport');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated', 'true');
  const input = await openAirportDateInput(page);
  const [year, month] = SUMMARY_FIXTURE.todayKst.split('-');
  const history = await page.evaluate(() => window.history.length);
  // Chromium commits the 2nd on the way to the 25th.
  let before = dates.length;
  await input.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('25', { delay: 50 });
  const day = `${year}-${month}-25`;
  await expect(input).toHaveValue(day);
  await expect.poll(() => dates.slice(before)).toEqual([day]);
  await expect(page).toHaveURL(new RegExp(`date=${day}`));
  // Enter applies a typed month at once; it passes January on the way to October.
  before = dates.length;
  // The finished day moved the caret on to the year; go back to the month.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('10', { delay: 50 });
  await page.keyboard.press('Enter');
  const october = `${year}-10-25`;
  await expect.poll(() => dates.slice(before)).toEqual([october]);
  await expect(input).toHaveValue(october);
  await page.waitForTimeout(1200);
  expect(dates.slice(before)).toEqual([october]);
  expect(await page.evaluate(() => window.history.length)).toBe(history + 2);
});
