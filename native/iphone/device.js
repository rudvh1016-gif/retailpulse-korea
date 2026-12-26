/* global trial */
import {isValidSummaryRefreshPayload} from '../../lib/summary-refresh-policy';
import {kstDayOf} from '../../lib/kst';
(()=>{
 if(location.origin!=='https://koretaildata.com')return;
 window.__KORETAIL_IPHONE__=true;
 // Only hide browser installation and web push controls.
 const installStyles=()=>{
  if(!document.head)return false;
  const style=document.createElement('style');
  style.textContent='.guide-install,.install-app-button,#wait-settings{display:none!important}';
  document.head.appendChild(style);
  return true;
 };
 if(!installStyles()){
  const observer=new MutationObserver(()=>{if(installStyles())observer.disconnect();});
  observer.observe(document,{childList:true,subtree:true});
 }
 const key='koretail-device-forecast-v2';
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
 async function saveSummary(response){
  try{
   const text=await response.clone().text();
   if(text.length>600000)return;
   const now=Date.now(),today=kstDayOf(new Date(now).toISOString());
   const usable=value=>isValidSummaryRefreshPayload(value,today)&&value.todayKst===today&&
    value.readStatus?.status==='COMPLETE'&&Date.parse(value.generatedAt)<=now;
   const body=JSON.parse(text);
   if(!usable(body))return;
   let previous;
   try{previous=JSON.parse(localStorage.getItem(key)||'null');}catch{/* Replace an unreadable copy. */}
   if(!usable(previous)||Date.parse(previous.generatedAt)<Date.parse(body.generatedAt))localStorage.setItem(key,text);
  }catch{/* Storage failure or invalid data must not affect the live response. */}
 }
 const read=window.fetch.bind(window);
 window.fetch=async function(input,init){
  const url=new URL(input instanceof Request?input.url:input,location.href);
  const response=await read(input,init);
  // Start the copy before the live reader consumes the original stream.
  // Never hold its headers or body behind the separate offline write.
  if(response.ok&&url.origin===location.origin&&url.pathname==='/api/live/summary'&&
     /^(?:\?_day=\d{4}-\d{2}-\d{2})?$/.test(url.search))void saveSummary(response);
  return response;
 };
})();
