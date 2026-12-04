import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {tofuCharacters} from './font-glyphs';

// A bundled subset without modern Hangul is an unversioned-resource sentinel.
// Keep it in memory; this regression also works in shallow CI checkouts.
const legacy=readFileSync('public/fonts/pretendard/PretendardVariable.subset.0.woff2');
for(const width of [1000,1440])test(`menu renders all glyphs in the official Pretendard family without duplicate subset requests ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:900});let legacyRequests=0;const fontRequests:string[]=[];
 page.on('request',request=>{if(/\/fonts\/pretendard\/PretendardVariable\.subset\.\d+\.woff2(?:\?|$)/.test(request.url()))fontRequests.push(request.url());});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{}}));
 await page.route('**/fonts/koretail-sans-variable.woff2',r=>{legacyRequests++;return r.fulfill({contentType:'font/woff2',body:legacy});});
 await page.goto('/ko/airport');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');await page.evaluate(()=>document.fonts.ready);
 const menu=page.locator('.shopping-desktop-entry');await expect(menu).toBeVisible();await expect(menu).toHaveText('외국인은 뭘 살까?');
 expect(await tofuCharacters(menu)).toEqual([]);
 const cdp=await page.context().newCDPSession(page);await cdp.send('DOM.enable');await cdp.send('CSS.enable');
 const {root}=await cdp.send('DOM.getDocument'),{nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'.shopping-desktop-entry'});
 const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId}) as {fonts:Array<{glyphCount:number;isCustomFont:boolean;familyName:string}>};
 const drawn=fonts.filter(font=>font.glyphCount>0);
 expect(drawn.length).toBeGreaterThan(0);
 expect(drawn.every(font=>font.isCustomFont)).toBe(true);
 expect([...new Set(drawn.map(font=>font.familyName))]).toEqual(['Pretendard Variable']);
 expect(legacyRequests).toBe(0);
 expect(fontRequests.length).toBeGreaterThan(0);
 expect(new Set(fontRequests).size).toBe(fontRequests.length);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.locator('.site-header').screenshot({path:info.outputPath('menu-font.png')});
});
