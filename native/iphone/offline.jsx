import 'shell.css';
import Link from 'next/link';
import {createRoot} from 'react-dom/client';
import RetailPulseApp from '../../app/retailpulse-app';
import {AirportFocusGlance} from '../../app/airport-focus-production';
import {isValidSummaryRefreshPayload} from '../../lib/summary-refresh-policy';
const kstDay=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const day=kstDay();
let saved;
try {
 const data=JSON.parse(localStorage.getItem('koretail-device-forecast-v2')||'null');
 if(isValidSummaryRefreshPayload(data,day)&&data.serviceDateKst===day&&Date.parse(data.generatedAt)<=Date.now()){
  data.airport.congestion=[];
  saved=data;
 }
}catch{/* No local report on first launch. */}
window.fetch=async resource=>{
 const u=new URL(resource instanceof Request?resource.url:resource,location.href);
 if(saved&&kstDay()===day&&u.pathname==='/api/live/summary'&&(u.searchParams.get('date')||day)===day&&!u.searchParams.has('month')){
  return new Response(JSON.stringify(saved),{headers:{'Content-Type':'application/json'}});
 }
 return new Response(null,{status:503});
};
const lang=location.pathname.split('/')[1];
const language=['ko','en','zh','ja'].includes(lang)?lang:'ko';
const [message,empty,retry]={
 ko:['오프라인 · 오늘 저장본','오프라인 · 오늘 저장된 예보가 없습니다.','다시 연결'],
 en:['Offline · Saved today','Offline · No forecast saved today.','Reconnect'],
 zh:['离线 · 今日保存','离线 · 今日暂无保存的预报。','重新连接'],
 ja:['オフライン · 本日の保存分','オフライン · 本日の保存データはありません。','再接続']
}[language];
const root=createRoot(document.getElementById('root'));
function render(){
 const at=saved?new Date(saved.generatedAt).toLocaleTimeString('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):null;
 root.render(<>
  <div role="status" style={{padding:'8px 14px',color:'#163357',background:'#eaf3ff',fontSize:'14px',textAlign:'center'}}>
   {at?message+' '+at+' KST':empty} <Link href={'/'+language}>{retry}</Link>
  </div>
  <RetailPulseApp key={kstDay()} initialLang={language} initialRoute initialView="airport-glance" initialScope="airport-home" AirportGlance={AirportFocusGlance}/>
 </>);
}
render();
function expire(){
 if(!saved||kstDay()===day)return;
 saved=undefined;
 render();
}
document.addEventListener('visibilitychange',expire);
window.addEventListener('pageshow',expire);
setInterval(expire,10000);
