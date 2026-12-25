import 'shell.css';
import Link from 'next/link';
import {createRoot} from 'react-dom/client';
import RetailPulseApp from '../../app/retailpulse-app';
import {AirportFocusGlance} from '../../app/airport-focus-production';
import {isValidSummaryRefreshPayload} from '../../lib/summary-refresh-policy';
import {kstDay} from '../../lib/demand-presentation';
import {nextKstMidnight} from '../../app/live-summary';
const day=kstDay(Date.now());
let saved;
try {
 const data=JSON.parse(localStorage.getItem('koretail-device-forecast-v2')||'null');
 if(isValidSummaryRefreshPayload(data,day)&&data.todayKst===day&&data.readStatus?.status==='COMPLETE'&&Date.parse(data.generatedAt)<=Date.now()){
  data.airport.congestion=[];
  data.airport.transferForecast=[];
  saved=data;
 }
}catch{/* No local report on first launch. */}
window.fetch=async resource=>{
 const u=new URL(resource instanceof Request?resource.url:resource,location.href);
 if(saved&&kstDay(Date.now())===day&&u.origin===location.origin&&u.pathname==='/api/live/summary'&&
    (u.searchParams.get('date')??day)===day&&(u.searchParams.get('_day')??day)===day&&!u.searchParams.has('month')){
  return new Response(JSON.stringify(saved),{headers:{'Content-Type':'application/json'}});
 }
 return new Response(null,{status:503});
};
const lang=location.pathname.split('/')[1];
// The comparison frames and commute tools are online resources. Keep the
// current tab and any draft in place instead of navigating to an empty frame.
document.addEventListener('click',event=>{
 const button=event.target.closest?.('#kr-launch,#country-flow-tab-flights,#airport-glance-tabs [aria-controls="airport-insight-analysis"]');
 if(!button)return;
 event.preventDefault();
 event.stopPropagation();
 window.alert('이 기능은 인터넷 연결이 필요합니다. 화면 위의 ‘다시 연결’을 눌러 주세요.');
},true);
const root=createRoot(document.getElementById('root'));
function render(){
 const at=saved?new Date(saved.generatedAt).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):null;
 root.render(<>
 <div role="status" style={{padding:'8px 14px',color:'#163357',background:'#eaf3ff',fontSize:'14px',textAlign:'center'}}>
 {at?'오프라인 · 오늘 '+at+' 저장본 (한국 시각)':'오프라인 · 오늘 저장된 예보가 없습니다.'} <Link href="/ko">다시 연결</Link>
 </div>
 <RetailPulseApp initialLang={['ko','en','zh','ja'].includes(lang)?lang:'ko'} initialRoute initialView="airport-glance" initialScope="airport-home" AirportGlance={AirportFocusGlance}/>
 </>);
}
render();
// A suspended web view can resume after the KST day has changed without a reload.
function expire(){
 if(!saved||kstDay(Date.now())===day)return;
 saved=undefined;
 render();
}
if(saved){
 setTimeout(expire,nextKstMidnight(Date.now())-Date.now());
 document.addEventListener('visibilitychange',expire);
 window.addEventListener('pageshow',expire);
}
