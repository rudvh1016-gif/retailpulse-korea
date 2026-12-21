import { checkpointLayout } from './airport-checkpoint-layout';
import { queueHeat,type QueueHeatReading } from './airport-queue-heat';
export type Terminal='T1'|'T2';
export type Episode={at:number;start:number;zone:string;wait:string};

// Unknown observations never clear congestion. A fresh, complete recovery
// starts a new episode only when the threshold is crossed again.
export function observeWait(terminal:Terminal,rows:QueueHeatReading[],now:number,prior?:Episode):Episode|undefined {
 const slots=checkpointLayout(terminal,rows).flat();
 let peak=45,zone='',wait='',at=0,recovered=true;
 for(const cell of slots){
  const r=cell.row;
  if(!r||r.collectionStatus!=='LIVE'||r.freshness!=='LIVE'){recovered=false;continue;}
  const {state}=queueHeat(r,now);
  if(state!=='closed'&&state!=='current'&&state!=='zero'){recovered=false;continue;}
  const stamp=Date.parse(r.observedAt);
  if((at&&at!==stamp)||(prior&&stamp<=prior.at))return prior;
  at=stamp;
  if(state==='zero'&&cell.key===prior?.zone)recovered=false;
  if(state!=='current')continue;
  const minutes=r.waitTimeRaw==='60+'?60:r.waitTimeMinutes;
  if(minutes!=null&&minutes>peak){
   peak=minutes;
   zone=cell.key;
   wait=r.waitTimeRaw==='60+'?'60분 이상':minutes+'분';
  }
 }
 if(!zone)return recovered?undefined:prior;
 return {at,start:prior?.start??at,zone,wait};
}
export function waitMessage(terminal:Terminal,event:Episode){
 const time=new Date(event.at+9*3600000).toISOString().slice(11,16);
 return JSON.stringify({title:terminal+' 출국장 대기 45분 초과',
  body:event.zone+' 구역 '+event.wait+' · '+time+' 관측',tag:'wait-'+terminal});
}
