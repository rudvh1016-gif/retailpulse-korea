import {test,expect} from '@playwright/test';
import snapshot from '../data/airport-focus-preview/arrival-allowances.json' with {type:'json'};
import {SUMMARY_FIXTURE,routeSummary} from './summary-fixture';
for(const lang of ['ko','en','zh','ja'])for(const width of [390,1440])test(`canonical home navigation, history and selected date/terminal ${lang} ${width}`,async({page,request})=>{
 await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});await page.route('**/api/**',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${lang}/airport?date=2026-10-19&terminal=T2`);await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const nav=page.locator(width<1000?'.bottom-nav':'.top-nav'),home=nav.locator('a').first();await expect(home).toHaveAttribute('href',`/${lang}?date=2026-10-19&terminal=T2`);await home.click();
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();expect(new URL(page.url()).pathname).toBe('/'+lang);expect(new URL(page.url()).searchParams.get('date')).toBe('2026-10-19');expect(new URL(page.url()).searchParams.get('terminal')).toBe('T2');
 await page.goBack();await expect(page.getByRole('tab',{name:'T2',exact:true})).toHaveAttribute('aria-selected','true');await page.goForward();expect(new URL(page.url()).pathname).toBe('/'+lang);
 const next=lang==='en'?'ko':'en';await page.getByLabel('Language',{exact:true}).selectOption(next);await expect(page).toHaveURL(new RegExp('/'+next+'\\?'));expect(new URL(page.url()).searchParams.get('date')).toBe('2026-10-19');expect(new URL(page.url()).searchParams.get('terminal')).toBe('T2');
 const alias=await request.get(`/${lang}/airport-glance?date=2026-10-19&terminal=T2`);expect(alias.status()).toBe(200);const html=await alias.text();expect(html).toMatch(new RegExp('<link[^>]+rel="canonical"[^>]+href="[^"?]*'+lang+'"'));
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
test('unhydrated preparation HTML exposes scoped duty-free thresholds without default traveler conditions',async({request,browser,baseURL})=>{
 const response=await request.get('/ko/airport-prepare');expect(response.status()).toBe(200);const raw=await response.text(),section=raw.match(/<section[^>]*data-testid="arrival-reviewed-overview"[^>]*>([^]*?)<\/section>/)?.[1];expect(section).toBeTruthy();
 for(const country of snapshot.countries)expect(section).toContain(country.name);
 expect(section).toContain('5,000위안');expect(section).toContain('2,000위안');
 expect(section).not.toMatch(/<a |원문|선택할 조건/);
 const context=await browser.newContext({baseURL,javaScriptEnabled:false,viewport:{width:390,height:900}});const page=await context.newPage();await page.goto('/ko/airport-prepare');const overview=page.getByTestId('arrival-reviewed-overview');await expect(overview).toBeVisible();await expect(overview.locator('li')).toHaveCount(snapshot.countries.length);await expect(page.getByRole('combobox',{name:'도착 국가·지역',exact:true})).toHaveValue('');await context.close();
});

test('mobile allowance summary and healthy connection notice',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',routeSummary({...SUMMARY_FIXTURE,sources:[]}));
 await page.goto('/ko/more');
 const status=page.locator('#collection-status .collection-result');
 await expect(status).toContainText('현재 보고된 수집 오류가 없습니다');
 expect(await status.evaluate(el=>getComputedStyle(el,'::before').content)).toBe('none');
 await page.locator('#collection-status').screenshot({path:info.outputPath('connection.png')});
 await page.goto('/ko/airport-prepare');
 const overview=page.getByTestId('arrival-reviewed-overview');
 await expect(overview).toBeVisible();
 await page.evaluate(()=>document.fonts.ready);
 await overview.evaluate(el=>window.scrollBy({top:el.getBoundingClientRect().top-168,behavior:'instant'}));
 await page.screenshot({path:info.outputPath('allowances.png')});
 await expect(overview.locator('a')).toHaveCount(0);
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:844});
  expect(await overview.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 }
 await page.locator('#arrival-allowances > label select').selectOption('SG');
 await expect(overview).toHaveCount(0);
 await expect(page.getByLabel('싱가포르 밖 체류')).toContainText('2일 이상');
});
