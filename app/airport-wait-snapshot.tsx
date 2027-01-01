import {useSyncExternalStore} from 'react';
import {activeCheckpointWaits,isLongWait,LONG_WAIT_MINUTES,queueKey} from '../lib/airport-queue-representatives';
import {friendlyCheckpointName} from '../lib/airport-today-summary';
import {kstNowIsoOf} from '../lib/kst';
import {checkpointLayout} from '../lib/airport-checkpoint-layout';
import {CHECKPOINT_OFFICIAL_WAIT_URLS} from '../lib/airport-home-wait';
import {displayedQueueMinutes} from '../lib/airport-queue-representatives';
import {queueHeat,type QueueHeatReading} from '../lib/airport-queue-heat';
import type {GlanceScope} from '../lib/airport-glance';
import type {Lang} from './retailpulse-data';
import {AirportShiftLink,SellerVisitChoice} from './shift-entry';
import {GlanceIcon} from './glance-icons';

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
 const readings=activeCheckpointWaits(rows,now,scope);
 if(!readings.length){
  const last=Math.max(...rows.filter(r=>scope==='all'||r.terminal===(scope==='CONCOURSE'?'T1':scope))
   .map(r=>Date.parse(r.observedAt)).filter(at=>Number.isFinite(at)&&at<=now));
  if(lang==='ko'&&Number.isFinite(last)){
   const stamp=kstNowIsoOf(new Date(last).toISOString()).slice(5,16).replace('T',' ');
   return <p className="k-note" role="status">현재 대기시간 확인 중 · 마지막 관측 {stamp}</p>;
  }
  return <p className="k-note">{empty}</p>;
 }
 const [order,unit,observed]=labels[lang];
 const times=readings.map(({row})=>Date.parse(row.observedAt));
 const stamp=(ms:number)=>kstNowIsoOf(new Date(ms).toISOString()).slice(11,16);
 const start=stamp(Math.min(...times)),end=stamp(Math.max(...times));
 const observedTime=start===end?start:start+'–'+end;
 const age=Math.floor((now-Math.min(...times))/60_000);
 const alerts=readings.filter(({minutes})=>isLongWait(minutes)).length;
 const notice=alerts>0&&lang==='ko'?<strong className="wait-alert-count">{LONG_WAIT_MINUTES}분 이상 {alerts}곳</strong>:null;
 // Terminal view follows the physical order, even when a reading disappears.
 if(lang==='ko')return <div className="checkpoint-ranking checkpoint-map">
   <p><span>{observedTime} 관측{age>=5?' · '+age+'분 전':readings.length===1?'':' · '+readings.length+'곳'}</span>{notice}</p>
   {(['T1','T2'] as const).map(terminal=>{
     const current=readings.filter(item=>item.row.terminal===terminal);
     const values=new Map(current.map(item=>[shortName(item.row.zone),item]));
     if(!current.length)return null;
     const order=[...lines[terminal],...[...values.keys()].filter(key=>!lines[terminal].includes(key)).sort()];
     const expired=checkpointLayout(terminal,rows,true).flat().filter(({row,key})=>
       row&&!values.has(key)&&queueHeat(row,now).state==='stale'&&isLongWait(displayedQueueMinutes(row)));
     const longest=current[0].minutes;
     const highlight=current.some(item=>item.minutes!==longest);
     return <div className="checkpoint-terminal" key={terminal}>
       {scope==='all'&&<strong>{terminal==='T1'?'제1터미널':'제2터미널'}</strong>}
       <ol className="checkpoint-line" data-layout={terminal} aria-label={terminal+' 출국장 대기 시간'}>
        {order.map(zone=>{
          const item=values.get(zone);
          const value=item?item.minutes+(item.row.waitTimeRaw?.trim()==='60+'?'+':''):'—';
          const title=item?stamp(Date.parse(item.row.observedAt))+' 관측':'확인된 시간 없음';
          const Entry=day?'a':'span';
          return <li key={zone} data-wait-alert={isLongWait(item?.minutes)||undefined} data-longest={highlight&&item?.minutes===longest||undefined} data-missing={!item||undefined}>
            <Entry href={day?`/${lang}/airport?terminal=${terminal}&date=${day}#airport-checkpoints-title`:undefined} title={title}
              aria-label={terminal+' 출국장 '+zone+' · '+(item?value+'분 · ':'')+title}>
              <span className="checkpoint-code">{zone}</span><b>{value}{item&&<small>분</small>}</b>
            </Entry>
          </li>;
        })}
       </ol>
       {expired.length>0&&<p className="k-note checkpoint-recheck">
        {expired.map(cell=>cell.key).join('·')} 재확인 중 · <a href={CHECKPOINT_OFFICIAL_WAIT_URLS[terminal]} target="_blank" rel="noopener noreferrer">{terminal} 공식 대기시간 ↗</a>
       </p>}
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

// A direct link from the home wait table or a notice still opens the observations.
function waitView() {
 if (!window.matchMedia('(max-width: 600px)').matches) return 'desktop';
 return ['#wait-times','#airport-checkpoints-title'].includes(window.location.hash) ? 'detail' : 'summary';
}
function subscribeWaitView(update:()=>void) {
 const media=window.matchMedia('(max-width: 600px)');
 media.addEventListener('change',update);
 window.addEventListener('hashchange',update);
 return ()=>{
  media.removeEventListener('change',update);
  window.removeEventListener('hashchange',update);
 };
}

export function AirportWaitSnapshot({rows,terminal,now}:{
 rows:(QueueHeatReading & {waitingCount?:number|null})[]; terminal:'all'|'T1'|'T2'; now:number;
}){
 const view=useSyncExternalStore(subscribeWaitView,waitView,()=> 'summary');
 if (view==='summary') return null;
 return <section className="flow-waits" id="wait-times" aria-label="출국장 대기 시간">
   <div className="flow-card-head">
     <h2 id="airport-checkpoints-title" data-heading="section"><span className="heading-marker" aria-hidden="true"/>출국장 대기 시간</h2>
   </div>
   <CheckpointRanking rows={rows} now={now} scope={terminal} lang="ko" empty="최근 대기 정보가 없어요"/>
   {rows.length>0&&<details className="wait-source"><summary>대기 인원과 관측 시각</summary>
    <ul>{rows.filter(row=>terminal==='all'||row.terminal===terminal).map(row=><li key={row.terminal+row.zone} data-terminal={row.terminal} data-observation={row.zone}>
     <span>{row.terminal} {friendlyCheckpointName(row.zone,'ko')}</span>
     <b>{row.waitingCount==null?'—':row.waitingCount.toLocaleString('ko-KR')+'명'}</b>
     <time dateTime={row.observedAt}>{kstNowIsoOf(row.observedAt).slice(5,16).replace('T',' ')}</time></li>)}</ul>
    <small>인천국제공항공사 · 한국 시간</small>
   </details>}
   {view==='desktop'&&<p className="truth-note"><AirportShiftLink terminal={terminal}>내 근무 브리핑 보기 <GlanceIcon name="right" size={15}/></AirportShiftLink></p>}
   <SellerVisitChoice origin="airport"/>
 </section>;
}
