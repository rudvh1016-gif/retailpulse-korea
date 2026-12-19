import 'shell.css';
import Link from 'next/link';
import {createRoot} from 'react-dom/client';
import RetailPulseApp from '../../app/retailpulse-app';
import {AirportFocusGlance} from '../../app/airport-focus-production';
import {kstDay,forToday,savedForecast} from './forecast';
let day=kstDay();
let saved=savedForecast();
window.fetch=async resource=>{
 const u=new URL(resource instanceof Request?resource.url:resource,document.baseURI);
 if(saved&&kstDay()===day&&forToday(u)){
  return new Response(JSON.stringify(saved),{headers:{'Content-Type':'application/json'}});
 }
 return new Response(null,{status:503});
};
const lang=new URL(document.baseURI).pathname.split('/')[1];
const language=['ko','en','zh','ja'].includes(lang)?lang:'ko';
document.documentElement.lang=language;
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
  <div role="status" style={{padding:'4px 14px',color:'#163357',background:'#eaf3ff',fontSize:'14px',display:'flex',alignItems:'center',justifyContent:'center',gap:'8px'}}>
   <span>{at?message+' '+at+' KST':empty}</span>
   <Link style={{display:'inline-flex',alignItems:'center',minHeight:'44px',fontWeight:600,whiteSpace:'nowrap',color:'#0759c8'}} href={'/'+language+'?entry=glance'}>{retry}</Link>
  </div>
  <RetailPulseApp key={kstDay()} initialLang={language} initialRoute initialView="airport-glance" initialScope="airport-home" AirportGlance={AirportFocusGlance}/>
 </>);
}
render();
function expire(){
 if(kstDay()===day&&(!saved||Date.parse(saved.generatedAt)<=Date.now()))return;
 day=kstDay();
 saved=savedForecast();
 render();
}
document.addEventListener('visibilitychange',expire);
window.addEventListener('pageshow',expire);
setInterval(expire,10000);
