const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {writeFileSync} = require('node:fs');
const {chromium} = require('playwright-core');

const origin = 'https://koretaildata.com';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const adb = (...args) => execFileSync('adb',args,{encoding:'utf8',timeout:18000});
const nav = ['한눈에','공항현황','국가별 흐름','미리 준비','더보기'];
const selectors = ['button[aria-label="항공편 검색"]','#airport-insight-tab-briefing','button[aria-label="전체"]',...nav.map(name=>'a[aria-label="'+name+'"]')];

async function capture(page,name) {
  await page.evaluate(()=>document.fonts.ready);
  await wait(900);
  writeFileSync('device-screens/android-'+name+'.png',execFileSync('adb',['exec-out','screencap','-p'],{maxBuffer:16000000,timeout:15000}));
}
async function homeLayout(page) {
  await page.locator('#airport-insight-tab-briefing').waitFor();
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.evaluate(()=>document.fonts.ready);
  await wait(850);
  return page.evaluate(list=>({
    width: innerWidth, css:[...document.styleSheets].map(sheet=>sheet.href).filter(Boolean).sort(),
    controls:list.map(selector=>{
      const e=document.querySelector(selector), r=e.getBoundingClientRect(), style=getComputedStyle(e);
      return {selector,href:e.getAttribute('href')?.split('?')[0],text:e.innerText.trim(),font:style.fontFamily,
        fontSize:style.fontSize,color:style.color,x:r.x,y:e.matches('a')?innerHeight-r.bottom:r.y,w:r.width,h:r.height};
    })
  }),selectors);
}
async function run(){
  let browser;
  for(let attempt=0;attempt<25 && !browser;attempt++){
    try {browser=await chromium.connectOverCDP('http://127.0.0.1:9222',{timeout:3000});}
    catch {await wait(700);}
  }
  assert(browser,'Chrome debugging connection');
  const context=browser.contexts()[0];
  let page;
  for(let i=0;i<40 && !page;i++){
    page=context.pages().find(p=>p.url().startsWith(origin));
    if(!page) await wait(700);
  }
  assert(page,'Launcher opened production site. Visible pages: '+context.pages().map(p=>p.url()));
  page.setDefaultTimeout(25000);
  console.log('Launched',page.url(),adb('shell','dumpsys','activity','activities').split('\n').find(l=>l.includes('topResumedActivity')));
  const network=new Set();
  context.on('request',r=>{if(r.url().startsWith(origin+'/api/'))network.add(new URL(r.url()).pathname);});
  await page.getByRole('link',{name:'한눈에 열기',exact:true}).first().waitFor();
  await capture(page,'intro');
  await page.getByRole('link',{name:'한눈에 열기',exact:true}).first().click();
  const actual=await homeLayout(page);
  await capture(page,'home');
  for(const terminal of ['T1','T2']){
    const button=page.locator('button[aria-label="'+terminal+'"]').first();
    await button.click();
    await page.waitForFunction(t=>document.querySelector('button[aria-label="'+t+'"]').getAttribute('aria-pressed')==='true',terminal);
  }
  assert(await page.getByText('출국장 대기 시간',{exact:true}).first().count());
  await page.getByRole('tab',{name:'내 근무 브리핑'}).click();
  await page.waitForURL(/insight=briefing/);
  const terminalSelect=page.locator('select').filter({has:page.locator('option[value=T2]')}).first();
  if(await terminalSelect.isVisible()) await terminalSelect.selectOption('T2');
  await capture(page,'briefing');
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.locator('#airport-insight-tab-briefing').waitFor();
  for(const [label,route,shot] of [['공항현황','airport','airport'],['국가별 흐름','airport-countries','countries'],['미리 준비','airport-prepare',null],['더보기','more',null]]){
    await page.locator('a[aria-label="'+label+'"]').first().click();
    await page.waitForURL(url=>url.pathname==='/ko/'+route);
    await page.locator('main').waitFor();
    if(shot)await capture(page,shot);
    console.log('Verified navigation',label,page.url());
  }
  adb('shell','input','keyevent','223');await wait(900);adb('shell','input','keyevent','224');adb('shell','wm','dismiss-keyguard');
  await page.waitForFunction(()=>!document.hidden);
  assert.equal(new URL(page.url()).pathname,'/ko/more');
  adb('shell','cmd','connectivity','airplane-mode','enable');adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
  try {
    await page.waitForFunction(()=>!navigator.onLine,null,{timeout:30000});
    assert((await page.locator('body').innerText()).trim().length>50);
    console.log('Offline: already opened page retained');
  } finally {
    adb('shell','cmd','connectivity','airplane-mode','disable');adb('shell','svc','wifi','enable');adb('shell','svc','data','enable');
  }
  await page.waitForFunction(()=>navigator.onLine);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('a[aria-label="한눈에"]').first().click();
  await page.locator('#airport-insight-tab-briefing').waitFor();

  // Open the canonical URL from Android's normal Chrome entry point as an independent baseline.
  adb('shell','am','start','-W','-a','android.intent.action.VIEW','-d',origin+'/ko','com.android.chrome');
  let reference;
  for(let i=0;i<30&&!reference;i++){
    reference=context.pages().find(p=>p!==page && p.url().startsWith(origin+'/ko'));
    if(!reference)await wait(400);
  }
  assert(reference,'Independent Chrome tab');
  const expected=await homeLayout(reference);
  assert.equal(actual.width,expected.width);
  assert.deepEqual(actual.css,expected.css);
  for(const [i,item] of actual.controls.entries()){
    const base=expected.controls[i];
    for(const key of ['selector','text','font','fontSize','color','href']) assert.equal(item[key],base[key],item.selector+' '+key);
    for(const key of ['x','y','w','h']) assert(Math.abs(item[key]-base[key])<=2,JSON.stringify([key,item,base]));
  }
  writeFileSync('device-screens/android-parity.json',JSON.stringify({actual,expected,network:[...network]},null,2));
  console.log('PASS: production HTML, CSS, navigation, layout, T1/T2, briefing, Back, wake, network recovery');
  await browser.close();
}
run().catch(e=>{console.error(e);process.exit(1);});
