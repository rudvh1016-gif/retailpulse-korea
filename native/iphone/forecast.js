import {isValidSummaryRefreshPayload} from '../../lib/summary-refresh-policy';

const key='koretail-device-forecast-v2';
export const kstDay=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
export function forToday(url) {
 return url.origin==='https://koretaildata.com' && url.pathname==='/api/live/summary'
  && ['', '?date='+kstDay(), '?_day='+kstDay()].includes(url.search);
}
function usable(value){
 return value?.readStatus?.status==='COMPLETE' && value.todayKst===kstDay()
  && isValidSummaryRefreshPayload(value,null) && Date.parse(value.generatedAt)<=Date.now();
}
export function savedForecast(){
 try {
  const raw=localStorage.getItem(key);
  if(!raw)return;
  const value=JSON.parse(raw);
  if(usable(value)){
   // Older installations may still have a complete document with live queue observations.
   value.airport.congestion=[];
   return value;
  }
 }catch{/* Invalid JSON should never pin the cache. */}
 try {localStorage.removeItem(key);}catch{/* Storage is disabled. */}
}
export function remember(text){
 if(text.length>600000)return;
 const value=JSON.parse(text);
 if(!usable(value))return;
 const old=savedForecast();
 if(old&&Date.parse(old.generatedAt)>=Date.parse(value.generatedAt))return;
 value.airport.congestion=[];
 localStorage.setItem(key,JSON.stringify(value));
}
