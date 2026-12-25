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
  // Capture the rendered viewport from the tab opened by the installed package.
  // Browser chrome is outside this image. Keep the Android activity identity in the CI log.
  await page.screenshot({path:'device-screens/android-'+name+'.png',timeout:45000});
  // Store listing images include the entire installed app and the real Android system bars.
  if (['home', 'briefing', 'peak', 'airport', 'countries', 'waits'].includes(name)) {
    const frame = execFileSync('adb', ['exec-out', 'screencap', '-p'], {timeout: 20000, maxBuffer: 16 * 1024 * 1024});
    assert.equal(frame.readUInt32BE(16), 1080);
    assert.equal(frame.readUInt32BE(20), 1920);
    writeFileSync('device-screens/android-system-' + name + '.png', frame);
  }
  console.log('Captured',name);
}
async function homeLayout(page) {
  await page.locator('#airport-insight-tab-briefing').waitFor();
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.evaluate(()=>document.fonts.ready);
  await wait(850);
  return page.evaluate(list=>({
    mode: ['browser','standalone','minimal-ui','fullscreen'].find(v=>matchMedia('(display-mode: '+v+')').matches),
    width: innerWidth, css:[...document.styleSheets].map(sheet=>sheet.href).filter(Boolean).sort(),
    controls:list.map(selector=>{
      const e=document.querySelector(selector), r=e.getBoundingClientRect(), style=getComputedStyle(e);
      return {selector,href:e.getAttribute('href')?.split('?')[0],text:e.innerText.trim(),font:style.fontFamily,
        fontSize:style.fontSize,color:style.color,x:r.x,y:e.matches('a')?innerHeight-r.bottom:r.y,w:r.width,h:r.height};
    })
  }),selectors);
}
let diagnosticPage;
async function run(){
  let browser;
  for(let attempt=0;attempt<90 && !browser;attempt++){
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
  diagnosticPage=page;
  page.setDefaultTimeout(45000);
  console.log('Launched',page.url(),adb('shell','dumpsys','activity','activities').split('\n').find(l=>l.includes('topResumedActivity')));
  const network=new Set();
  context.on('request',r=>{if(r.url().startsWith(origin+'/api/'))network.add(new URL(r.url()).pathname);});
  const intro=page.getByRole('link',{name:'한눈에 열기',exact:true}).first();
  const overview=page.locator('#airport-insight-tab-briefing');
  await intro.or(overview).first().waitFor({timeout:80000});
  if(await intro.isVisible()){
    await capture(page,'intro');
    await intro.click();
  }

  await homeLayout(page);
  const notice=page.locator('dialog.update-notice[open]');
  if(await notice.isVisible()){
    await capture(page,'notice');
    await notice.getByRole('button',{name:'일주일 동안 안 보기',exact:true}).click();
    await notice.waitFor({state:'hidden'});
  }
  await capture(page,'home');
  for(const terminal of ['T1','T2']){
    const button=page.locator('button[aria-label="'+terminal+'"]').first();
    await button.click();
    await page.waitForFunction(t=>document.querySelector('button[aria-label="'+t+'"]').getAttribute('aria-pressed')==='true',terminal);
  }
  const waits = page.getByRole('region', {name: '출국장 대기 시간', exact: true}).first();
  await waits.waitFor();
  await waits.evaluate(e => window.scrollTo({top: window.scrollY + e.getBoundingClientRect().top - innerHeight * 0.19, behavior: 'instant'}));
  await capture(page,'waits');
  await page.getByRole('tab',{name:'내 근무 브리핑'}).click();
  await page.waitForURL(/insight=briefing/);
  const settings=page.getByTestId('shift-settings');
  const edit=page.getByRole('button',{name:'설정 변경',exact:true});
  if(await edit.isVisible())await edit.click();
  await settings.getByRole('combobox',{name:'터미널',exact:true}).selectOption('T2');
  await settings.getByRole('combobox',{name:'업종',exact:true}).selectOption('fashion');
  await settings.getByRole('combobox',{name:'근무 시작',exact:true}).selectOption('07:00');
  await settings.getByRole('combobox',{name:'근무 종료',exact:true}).selectOption('15:00');
  await settings.getByRole('button',{name:'저장하고 보기'}).click();
  await page.getByTestId('shift-count').locator('strong').waitFor();
  await page.locator('.shift-peak strong').first().waitFor();
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.getByTestId('shift-count').evaluate(e=>window.scrollTo({top:window.scrollY+e.getBoundingClientRect().top-innerHeight*0.36,behavior:'instant'}));
  await capture(page,'briefing');
  const departurePeak = page.locator('.shift-peak').filter({hasText: '출발편 최다 시간'}).first();
  await departurePeak.locator('strong').waitFor();
  await departurePeak.evaluate(e => e.scrollIntoView({behavior: 'instant', block: 'center'}));
  await capture(page,'peak');
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.locator('#airport-insight-tab-briefing').waitFor();
  for(const [label,route,shot] of [['공항현황','airport','airport'],['국가별 흐름','airport-countries','countries'],['미리 준비','airport-prepare',null],['더보기','more',null]]){
    await page.locator('a[aria-label="'+label+'"]').first().click();
    await page.waitForURL(url=>url.pathname==='/ko/'+route);
    await page.locator('main').waitFor();
    if(label==='더보기')await page.getByRole('button',{name:'앱처럼 설치'}).first().waitFor();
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
  // The emulator can report online and serve cached pages before DNS and TLS recover.
  // Check a real HTTPS request as well as the reloaded home before comparing layouts.
  for(let attempt=0;attempt<12;attempt++){
    try{
      await page.goto(origin+'/ko',{waitUntil:'domcontentloaded',timeout:12000});
      await page.locator('#airport-insight-tab-briefing').waitFor({timeout:6000});
      const online=await page.evaluate(async()=>(
        await fetch('/api/live/summary',{cache:'no-store',signal:AbortSignal.timeout(8000)})
      ).ok);
      assert(online,'Live API after reconnect');
      break;
    }catch(err){if(attempt===11)throw err;await wait(1500);}
  }
  console.log('Network restored and live API reachable');
  const actual=await homeLayout(page);
  // Open the canonical URL from Android's normal Chrome entry point as an independent baseline.
  const appTarget=(await (await context.newCDPSession(page)).send('Target.getTargetInfo')).targetInfo.targetId;
  const referenceUrl=origin+'/support?android_qa_reference='+Date.now();
  adb('shell','am','start','-W','-a','android.intent.action.VIEW','-d',referenceUrl,'com.android.chrome');
  await wait(1800);
  let activity;
  for(let i=0;i<10 && !activity;i++){
    const windows=adb('shell','dumpsys','window','windows');
    activity=windows.split('\n').find(l=>l.includes('mCurrentFocus') && l.includes('ChromeTabbedActivity'));
    if(!activity)activity=adb('shell','dumpsys','activity','activities').split('\n').find(l=>/resumedactivity/i.test(l) && l.includes('ChromeTabbedActivity'));
    if(!activity)await wait(400);
  }
  console.log('Reference browser',activity);
  assert(activity,'Expected Android Chrome tab');
  // Android replaces the Custom Tabs target while launching a normal browser tab.
  const normal=await chromium.connectOverCDP('http://127.0.0.1:9222',{timeout:15000});
  let expected,referenceTarget;
  for(let i=0;i<25 && !expected;i++){
    for(const ref of normal.contexts()[0].pages()){
      if(ref.url()!==referenceUrl)continue;
      try{
        if(await ref.evaluate(()=>document.visibilityState==='visible')){
          referenceTarget=(await (await normal.contexts()[0].newCDPSession(ref)).send('Target.getTargetInfo')).targetInfo.targetId;
          assert.notEqual(referenceTarget,appTarget);
          await ref.goto(origin+'/ko',{waitUntil:'domcontentloaded'});
          await wait(1800);
          if(ref.url().includes('/service-guide'))await ref.getByRole('link',{name:'한눈에 열기',exact:true}).first().click();
          expected=await homeLayout(ref);
          if(expected)break;
        }
      }catch(err){if(!ref.isClosed())throw err;}
    }
    if(!expected)await wait(350);
  }
  assert(expected,'Visible independent Chrome tab');
  writeFileSync('device-screens/android-parity.json',JSON.stringify({actual,expected,appTarget,referenceTarget,network:[...network]},null,2));
  assert.equal(actual.mode,'browser');
  assert.equal(actual.mode,expected.mode);
  assert.equal(actual.width,expected.width);
  assert.deepEqual(actual.css,expected.css);
  for(const [i,item] of actual.controls.entries()){
    const base=expected.controls[i];
    for(const key of ['selector','text','font','fontSize','color','href']) assert.equal(item[key],base[key],item.selector+' '+key);
    for(const key of ['x','y','w','h']) assert(Math.abs(item[key]-base[key])<=2,JSON.stringify([key,item,base]));
  }
  console.log('PASS: production HTML, CSS, navigation, layout, T1/T2, briefing, Back, wake, network recovery');
  await normal.close();
  await browser.close();
}
run().catch(async e=>{
  if(diagnosticPage){
    try{
      const p=diagnosticPage;
      console.error('Current page',p.url(),await p.title(),(await p.locator('body').innerText({timeout:4000})).slice(0,1200));
      await capture(p,'diagnostic');
    }catch{}
  }
  console.error(e);process.exit(1);
});
