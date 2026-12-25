/* global trial */
(()=>{
 if(location.origin!=='https://koretaildata.com')return;
 window.__KORETAIL_IPHONE__=true;
 // Apply before first paint, including on older cached HTML. Updated React
 // clients replace the affected rows with the iPhone-specific presentation.
 const installStyles=()=>{
  if(!document.head)return false;
  const style=document.createElement('style');
  style.textContent=`
   .guide-install,.install-app-button,#wait-settings,.airport-duty-free-exchange,.k-exchange,
   [data-work="brief"],.transfer-forecast,.airport-sum-formula,.glance-transfers,.glance-passenger-sum,
   [data-testid="airport-sum-total"],[data-testid="tomorrow-transfer-status"]{display:none!important}
   html:not([data-koretail-app-content="ready"]) :is(.k-metrics>button:nth-child(2):not(:last-child),
     .kt-hero-comparison tr>:nth-child(2):not(:last-child),.kt-hero-comparison .airport-focus-shell,
     .focus-people-metric,.focus-report-lines,.focus-report-basis){display:none!important}
  `;
  document.head.appendChild(style);
  return true;
 };
 if(!installStyles()){
  const observer=new MutationObserver(()=>{if(installStyles())observer.disconnect();});
  observer.observe(document,{childList:true,subtree:true});
 }
 const key='koretail-device-forecast-v2';
 try{
  localStorage.removeItem('koretail:duty-free:verified-days:v1');
  const old=JSON.parse(localStorage.getItem(key)||'null');
  if(old?.airport?.transferForecast?.length){
   old.airport.transferForecast=[];
   localStorage.setItem(key,JSON.stringify(old));
  }
 }catch{/* A malformed local copy is ignored by the offline reader. */}
 try {
  localStorage.setItem('koretail-analytics-consent-v1','false');
  localStorage.removeItem('koretail-shift-analytics-choice-v1');
 } catch { /* Disabled storage never prevents navigation. */ }
 // Migrate only local, user-saved fields. Never replace a newer web form or send text to an API.
 const migrated='koretail-iphone-import-v2';
 try {
  if(!localStorage.getItem(migrated)&&Object.values(trial).some(Boolean)){
   const parse=key=>{try{return JSON.parse(trial[key]||'null');}catch{return null;}};
   const put=(key,value)=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify(value));};
   const pref=parse('koretail-worker-preview-preferences-v1');
   const store=parse('koretail-business-v1');
   if(pref&&['ALL','T1','T2','CONCOURSE'].includes(pref.place)){
    if(localStorage.getItem('koretail-airport-scope')===null)localStorage.setItem('koretail-airport-scope',pref.place==='ALL'?'all':pref.place);
    if(pref.configured)put('koretail-business-v1',{version:1,place:'airport',terminal:pref.place==='T2'?'T2':'T1',side:null,hours:pref.shift??null});
   }else if(store?.version===1)put('koretail-business-v1',store);
   for(const kind of ['office','team']){
    const draft=parse('koretail-writer-'+kind+'-v1');
    if(draft?.version!==1||!draft.entries||!Array.isArray(draft.choices))continue;
    const entries={};
    for(const [key,entry] of Object.entries(draft.entries)){
     if(!/^\d{4}-\d{2}-\d{2}\/(T1|T2|CONCOURSE|ALL)$/.test(key))continue;
     entries[key+'/all']=entry;
    }
    const groups={peak:'peak',compare:'comparison',subtotal:'volume',daily:'volume'};
    const topics=Array.from(new Set(draft.choices.map(key=>groups[key]).filter(Boolean)));
    put('koretail-report-v1-'+kind,{version:1,title:draft.title,fixed:draft.fixed,entries,topics});
   }
   localStorage.setItem(migrated,'1');
  }
 }catch{/* Keep the file origin and all existing drafts on storage failure. */}
 const read=window.fetch.bind(window);
 window.fetch=async function(input,init){
  const url=new URL(input instanceof Request?input.url:input,location.href);
  if(url.origin===location.origin&&url.pathname.startsWith('/api/live/duty-free-exchange'))return new Response(null,{status:403});
  const response=await read(input,init);
  if(!response.ok||url.origin!==location.origin||url.pathname!=='/api/live/summary')return response;
  // Project every date before application code or the offline cache reads it.
  const body=await response.json();
  if(body?.airport)body.airport.transferForecast=[];
  const text=JSON.stringify(body);
  if(text.length<=600000 && /^(?:\?_day=\d{4}-\d{2}-\d{2})?$/.test(url.search)){
   try{
    const now=Date.now(),today=new Date(now+9*3600000).toISOString().slice(0,10);
    const generated=Date.parse(body.generatedAt);
    if(body.mode==='live-summary'&&body.readStatus?.status==='COMPLETE'&&body.airport&&body.areas&&
       body.serviceDateKst===today&&body.todayKst===today&&Number.isFinite(generated)&&generated<=now){
     let previous;
     try{previous=JSON.parse(localStorage.getItem(key)||'null');}catch{/* Replace an unreadable copy. */}
     const last=Date.parse(previous?.generatedAt);
     if(previous?.serviceDateKst!==today||!Number.isFinite(last)||last>now||last<generated)localStorage.setItem(key,text);
    }
   }catch{/* A full or disabled store must not prevent live use. */}
  }
  return new Response(text,{status:response.status,headers:{'Content-Type':'application/json'}});
 };
})();
