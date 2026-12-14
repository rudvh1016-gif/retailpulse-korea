import {activeCheckpointWaits,queueKey} from '../lib/airport-queue-representatives';
import {friendlyCheckpointName} from '../lib/airport-today-summary';
import {kstNowIsoOf} from '../lib/kst';
import type {QueueHeatReading} from '../lib/airport-queue-heat';
import type {GlanceScope} from '../lib/airport-glance';
import type {Lang} from './retailpulse-data';
import {GlanceIcon} from './glance-icons';

const labels={
 ko:['대기 긴 순','분','관측'],en:['Longest waits first',' min','observed'],
 zh:['按等候时间从长到短','分钟','观测'],ja:['待ち時間が長い順','分','観測'],
};
export function CheckpointRanking({rows,now,scope,lang,day,empty}:{
 rows:QueueHeatReading[]; now:number; scope:GlanceScope; lang:Lang; day?:string; empty:string;
}){
 const readings=activeCheckpointWaits(rows,now,scope);
 if(!readings.length)return <p className="k-note">{empty}</p>;
 const [order,unit,observed]=labels[lang];
 const times=readings.map(({row})=>Date.parse(row.observedAt));
 const stamp=(ms:number)=>kstNowIsoOf(new Date(ms).toISOString()).slice(11,16);
 const start=stamp(Math.min(...times)),end=stamp(Math.max(...times));
 return <div className="checkpoint-ranking">
   <p>{order} · {start===end?start:start+'–'+end} {observed}</p>
   <ol className="checkpoint-list" data-many={readings.length>12}>
     {readings.map(({row,minutes})=>{
       const time=kstNowIsoOf(row.observedAt).slice(11,16);
       const value=minutes+(row.waitTimeRaw?.trim()==='60+'?'+':'')+unit;
       const zone=row.zone.replace(/^DG(\d+)_([A-Z0-9]+)$/i,'$1$2');
       return <li key={queueKey(row)}><a className="departure-wait"
         href={day?`/${lang}/airport?terminal=${row.terminal}&date=${day}#airport-checkpoints-title`:'#airport-checkpoints-title'}
         aria-label={`${row.terminal} ${friendlyCheckpointName(row.zone,lang)} · ${value} · ${time} ${observed}`} title={time+' '+observed}>
         <span data-terminal={row.terminal}>{row.terminal}</span><strong>{zone}</strong><b>{value}</b>
       </a></li>;
     })}
   </ol>
 </div>;
}

export function AirportWaitSnapshot({rows,terminal,now}:{
 rows:QueueHeatReading[]; terminal:'all'|'T1'|'T2'; now:number;
}){
 return <section className="flow-waits" aria-label="출국장 대기 시간">
   <div className="flow-card-head">
     <h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>출국장 대기 시간</h2>
     <a href="#airport-checkpoints-title">전체 보기<GlanceIcon name="right" size={15}/></a>
   </div>
   <CheckpointRanking rows={rows} now={now} scope={terminal} lang="ko" empty="최근 대기 시간은 전체 보기에서 확인해 주세요"/>
 </section>;
}
