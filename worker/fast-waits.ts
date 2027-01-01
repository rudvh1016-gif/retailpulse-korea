import {buildDataGoKrUrl} from '../lib/data-go-kr.mjs';
import {normalizeAirportCongestion,normalizeAirportCongestionT2} from '../lib/source-adapters';
import type {Terminal} from '../lib/wait-episode';
import type {QueueHeatReading} from '../lib/airport-queue-heat';

type Row=QueueHeatReading & {waitingCount:number;retrievedAt:string};
type Snapshot={attemptedAt?:number;status?:string;next:number;rows:Row[];used:number;day:number};
type Storage={get<T>(key:string):Promise<T|undefined>;put(key:string,value:unknown):Promise<void>};
const interval=180000,dayMs=86400000;
const endpoints={
 T1:'https://apis.data.go.kr/B551177/statusOfDepartureCongestion/getDepartureCongestion',
 T2:'https://apis.data.go.kr/B551177/statusOfDepartureCongestionT2/getDepartureCongestionT2',
};

// One durable reservation per terminal BEFORE network I/O, even on eviction or timeout.
// No retries or pagination here. Historical collection remains independent.
export function publicWaitBatch(b:Snapshot,now:number){
 const observedAt=b.rows[0]?.observedAt??null;
 const age=observedAt?now-Date.parse(observedAt):NaN;
 const rows=age>=0&&age<=360000?b.rows:[];
 return {rows,health:{status:b.status??'pending',attemptedAt:b.attemptedAt?new Date(b.attemptedAt).toISOString():null,
  observedAt,retrievedAt:b.rows[0]?.retrievedAt??null,reservedKst:b.used,live:rows.length>0}};
}
export class FastWaits{
 private pending=new Map<Terminal,Promise<Snapshot>>();
 constructor(private storage:Storage,private key?:string,private request:typeof fetch=fetch){}
 read(t:Terminal){
  const running=this.pending.get(t);
  if(running)return running;
  const current=this.load(t).finally(()=>this.pending.delete(t));
  this.pending.set(t,current);
  return current;
 }
 private async load(t:Terminal):Promise<Snapshot>{
  const id='fast:'+t;
  const last=this.key?await this.storage.get<Snapshot>(id):undefined;
  const now=Date.now(),day=Math.floor((now+32400000)/dayMs);
  if(last&&last.next>now)return last;
  const state:Snapshot={status:this.key?"reserved":"disabled",next:now+interval,day,used:last?.day===day?last.used:0,rows:last?.rows??[]};
  if(!this.key)return state;
  if(state.used>=480)return {...state,status:'budget'};
  state.attemptedAt=now;
  state.used++;
  await this.storage.put(id,state);
  try{
   const url=buildDataGoKrUrl(endpoints[t],this.key,{pageNo:'1',numOfRows:t==='T1'?'50':'20',type:'json',...(t==='T1'?{terminalId:'P01'}:{})});
   const request=this.request;
   state.status='network';
   const res=await request(url.href,{redirect:'error',signal:AbortSignal.timeout(7500),headers:{Accept:'application/json'}});
   state.status=res.ok?'format':'http-'+res.status;
   const text=res.ok?await res.text():'';
   const denial=text.match(/<(?:returnReasonCode|resultCode)>\s*(22|30|31|32)\s*<\//)?.[1];
   const root=res.ok&&!denial?(JSON.parse(text) as {response?:{header?:{resultCode?:string};body?:{items?:unknown[]|{item:unknown[]};totalCount?:unknown}}}).response:null;
   const code=denial??root?.header?.resultCode;
   if(res.status===429||['22','30','31','32'].includes(String(code))||res.status===403||res.status===401){
    state.status=res.status===429||code==='22'?'quota':'permission';
    state.next=Math.max(state.next,(day+1)*dayMs-32400000);
    return state;
   }
   if(!res.ok)return state;
   state.status=code==='00'?'shape':'provider';
   const body=root?.body,items=Array.isArray(body?.items)?body.items:body?.items?.item;
   if(code!=='00'||!Array.isArray(items)||!items.length||items.length>12||
      (body?.totalCount!=null&&Number(body.totalCount)!==items.length))return state;
   state.status='normalization';
   const at=new Date().toISOString();
   const normalize=t==='T1'?normalizeAirportCongestion:normalizeAirportCongestionT2;
   const rows=await Promise.all(items.map(async item=>{
    const {terminal,zone,observedAt,waitingCount,waitTimeMinutes,waitTimeRaw}=await normalize(item,at);
    if(terminal!==t||!(t==='T1'?/^DG[1-6]_[EW]$/:/^DG[12]_[ABCD]$/).test(zone)||
       !Number.isFinite(Date.parse(observedAt))||Date.parse(observedAt)>Date.parse(at)||
       waitingCount==null||waitingCount<0)throw Error('invalid checkpoint');
    return {terminal,zone,observedAt,waitingCount,waitTimeMinutes,waitTimeRaw,retrievedAt:at,freshness:'LIVE',collectionStatus:'LIVE' as const};
   }));
   state.status='inconsistent';
   if(new Set(rows.map(r=>r.zone)).size!==rows.length||new Set(rows.map(r=>r.observedAt)).size!==1)return state;
   state.status='unchanged';
   if(Date.parse(rows[0].observedAt)<=Date.parse(last?.rows[0]?.observedAt??'1970-01-01'))return state;
   state.rows=rows;
   state.status='ok';
  }catch{ /* Status is an allowlisted stage only. */ }
  finally{await this.storage.put(id,state);}
  return state;
 }
}
