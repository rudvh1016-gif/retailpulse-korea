import {useSyncExternalStore} from 'react';
import {activeCheckpointWaits,isLongWait,LONG_WAIT_MINUTES,queueKey} from '../lib/airport-queue-representatives';
import {friendlyCheckpointName} from '../lib/airport-today-summary';
import {kstNowIsoOf} from '../lib/kst';
import type {QueueHeatReading} from '../lib/airport-queue-heat';
import type {GlanceScope} from '../lib/airport-glance';
import type {Lang} from './retailpulse-data';
import {SellerVisitChoice} from './shift-entry';
import {trackPersonalEvent} from '../lib/personal-analytics';
import {GlanceIcon} from './glance-icons';

const phoneQuery='(max-width:820px)';
function watchPhone(onChange:()=>void){
 const screen=window.matchMedia(phoneQuery);
 screen.addEventListener('change',onChange);
 return ()=>screen.removeEventListener('change',onChange);
}
const isPhone=()=>window.matchMedia(phoneQuery).matches;
const lines={
 T1:['1E','1W','2E','2W','3E','3W','4E','4W','5E','5W','6E','6W'],
 T2:['1A','1B','1C','1D','2A','2B','2C','2D'],
};
const shortName=(zone:string)=>zone.replace(/^DG(\d+)_([A-Z0-9]+)$/i,'$1$2');

const labels={
 ko:['대기 긴 순','분','관측'],en:['Longest waits first',' min','observed'],
 zh:['按等候时间从长到短','分钟','观测'],ja:['待ち時間が長い順','分','観測'],
};
export function CheckpointRanking({rows,now,scope,lang,day,empty}:{
 rows:QueueHeatReading[]; now:number; scope:GlanceScope; lang:Lang; day?:string; empty:string;
}){
 const phone=useSyncExternalStore(watchPhone,isPhone,()=>false);
 const readings=activeCheckpointWaits(rows,now,scope);
 if(!readings.length)return <p className="k-note">{empty}</p>;
 const [order,unit,observed]=labels[lang];
 const times=readings.map(({row})=>Date.parse(row.observedAt));
 const stamp=(ms:number)=>kstNowIsoOf(new Date(ms).toISOString()).slice(11,16);
 const start=stamp(Math.min(...times)),end=stamp(Math.max(...times));
 const observedTime=start===end?start:start+'–'+end;
 const alerts=readings.filter(({minutes})=>isLongWait(minutes)).length;
 const notice=alerts>0&&lang==='ko'?<strong className="wait-alert-count">{LONG_WAIT_MINUTES}분 이상 {alerts}곳</strong>:null;
 // Terminal view follows the physical order, even when a reading disappears.
 // The dashboard still ranks every confirmed wait by duration.
 if((!day||phone)&&lang==='ko')return <div className="checkpoint-ranking checkpoint-map">
   <p><span>{observedTime} 관측{readings.length===1?'':' · '+readings.length+'곳'}</span>{notice}</p>
   {(['T1','T2'] as const).map(terminal=>{
     const current=readings.filter(item=>item.row.terminal===terminal);
     const values=new Map(current.map(item=>[shortName(item.row.zone),item]));
     if(!current.length)return null;
     const order=[...lines[terminal],...[...values.keys()].filter(key=>!lines[terminal].includes(key)).sort()];
     const longest=current[0].minutes;
     const highlight=current.some(item=>item.minutes!==longest);
     return <div className="checkpoint-terminal" key={terminal}>
       {scope==='all'&&<strong>{terminal==='T1'?'제1터미널':'제2터미널'}</strong>}
       <ol className="checkpoint-line" data-layout={terminal} aria-label={terminal+' 출국장 대기 시간'}>
        {order.map(zone=>{
          const item=values.get(zone);
          const value=item?item.minutes+(item.row.waitTimeRaw?.trim()==='60+'?'+':''):'—';
          const title=item?stamp(Date.parse(item.row.observedAt))+' 관측':'확인된 시간 없음';
          return <li key={zone} data-wait-alert={isLongWait(item?.minutes)||undefined} data-longest={highlight&&item?.minutes===longest||undefined} data-missing={!item||undefined}>
            <a href={day?`/${lang}/airport?terminal=${terminal}&date=${day}#airport-checkpoints-title`:'#airport-checkpoints-title'} title={title}
              aria-label={terminal+' 출국장 '+zone+' · '+(item?value+'분 · ':'')+title}>
              <span className="checkpoint-code">{zone}</span><b>{value}{item&&<small>분</small>}</b>
            </a>
          </li>;
        })}
       </ol>
     </div>;
   })}
 </div>;
 return <div className="checkpoint-ranking">
   <p><span>{order} · {observedTime} {observed}</span>{notice}</p>
   <ol className="checkpoint-list" data-many={readings.length>12}>
     {readings.map(({row,minutes})=>{
       const time=kstNowIsoOf(row.observedAt).slice(11,16);
       const value=minutes+(row.waitTimeRaw?.trim()==='60+'?'+':'')+unit;
       const zone=shortName(row.zone);
       return <li key={queueKey(row)} data-wait-alert={isLongWait(minutes)||undefined}><a className="departure-wait"
         href={day?`/${lang}/airport?terminal=${row.terminal}&date=${day}#airport-checkpoints-title`:'#airport-checkpoints-title'}
         aria-label={`${row.terminal} ${friendlyCheckpointName(row.zone,lang)} · ${value} · ${time} ${observed}`} title={time+' '+observed}>
         <span data-terminal={row.terminal}>{row.terminal}</span><strong className="checkpoint-code">{zone}</strong><b>{value}</b>
       </a></li>;
     })}
   </ol>
 </div>;
}

export function AirportWaitSnapshot({rows,terminal,now}:{
 rows:QueueHeatReading[]; terminal:'all'|'T1'|'T2'; now:number;
}){
 return <section className="flow-waits" id="wait-times" aria-label="출국장 대기 시간">
   <div className="flow-card-head">
     <h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>출국장 대기 시간</h2>
     <a href="#airport-checkpoints-title">전체 보기<GlanceIcon name="right" size={15}/></a>
   </div>
   <CheckpointRanking rows={rows} now={now} scope={terminal} lang="ko" empty="최근 대기 시간은 전체 보기에서 확인해 주세요"/>
   <p className="truth-note"><a className="shift-entry-link" style={{display:'inline-flex',alignItems:'center',minHeight:44}} onClick={()=>trackPersonalEvent('shift_airport_click',{language:'ko'})} href={'/ko?insight=briefing&from=airport'+(terminal==='all'?'':'&terminal='+terminal)}>내 근무 브리핑 보기 <GlanceIcon name="right" size={15}/></a></p>
   <SellerVisitChoice origin="airport"/>
 </section>;
}
