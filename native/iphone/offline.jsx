import 'shell.css';
import Link from 'next/link';
import {createRoot} from 'react-dom/client';
import RetailPulseApp from '../../app/retailpulse-app';
import {AirportFocusGlance} from '../../app/airport-focus-production';
import {isValidSummaryRefreshPayload} from '../../lib/summary-refresh-policy';
const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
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
 if(saved&&u.pathname==='/api/live/summary'&&(u.searchParams.get('date')||day)===day&&!u.searchParams.has('month')){
  return new Response(JSON.stringify(saved),{headers:{'Content-Type':'application/json'}});
 }
 return new Response(null,{status:503});
};
const at=saved?new Date(saved.generatedAt).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):null;
const lang=location.pathname.split('/')[1];
createRoot(document.getElementById('root')).render(<>
 <div role="status" style={{padding:'8px 14px',color:'#163357',background:'#eaf3ff',fontSize:'14px',textAlign:'center'}}>
 {at?'오프라인 · 오늘 '+at+' 저장본 (한국 시각)':'오프라인 · 오늘 저장된 예보가 없습니다.'} <Link href="/ko">다시 연결</Link>
 </div>
 <RetailPulseApp initialLang={['ko','en','zh','ja'].includes(lang)?lang:'ko'} initialRoute initialView="airport-glance" initialScope="airport-home" AirportGlance={AirportFocusGlance}/>
</>);
