import { FastWaits,publicWaitBatch } from './fast-waits';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { createWitnessedA4Reader,projectOverflowA4 } from '../lib/a4-overflow-public-read';
import { HIGH_WAIT_FRESH_MS } from '../lib/airport-congestion-observation';
import { observeWait,waitMessage,type Terminal,type Episode } from '../lib/wait-episode';
import type { QueueHeatReading } from '../lib/airport-queue-heat';
import { newVapid,parseDevice,sendPush,type Device,type Vapid } from './wait-webpush';

export interface WaitNamespace {
 idFromName(name:string):unknown;
 get(id:unknown):{fetch(request:Request):Promise<Response>};
}
interface AlarmStorage {
 sql:{exec<T=Record<string,unknown>>(query:string,...bindings:(string|number)[]):{toArray():T[];one():T}};
 get<T>(key:string):Promise<T|undefined>;
 put(key:string,value:unknown):Promise<void>;
 delete(key:string|string[]):Promise<unknown>;
 getAlarm():Promise<number|null>;
 setAlarm(time:number):Promise<void>;
 deleteAlarm():Promise<void>;
}
interface WaitState {storage:AlarmStorage;blockConcurrencyWhile(fn:()=>Promise<void>):Promise<void>}
type Bindings={CHECKPOINT_SOURCE_KEY?:string;DB:D1Database;A4_OVERFLOW_DB?:D1Database;RPK_A4_OVERFLOW_READS?:string};
type Row={id:string;sub:string;scope:string;expires:number;tested:number};
const reply=(data:object,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const tick=180000,lease=90*86400000,limit=1000;
export async function waitRoute(request:Request,ns?:WaitNamespace){
 const url=new URL(request.url);
 if(url.origin!=='https://koretaildata.com'||url.search||!ns)return reply({},404);
 if(request.method!=='GET'&&request.method!=='POST')return reply({},405);
 if(request.method==='POST'){
  if(request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return reply({},403);
  const length=Number(request.headers.get('content-length'));
  if(!Number.isInteger(length)||length<1||length>4096)return reply({},413);
 }
 try{return await ns.get(ns.idFromName('icn-wait-v1')).fetch(request);}
 catch{return reply({},503);}
}
export async function readings(env:Bindings,t:Terminal,now:number):Promise<QueueHeatReading[]>{
 let rows:Record<string,unknown>[]|null=null;
 if(env.RPK_A4_OVERFLOW_READS==='true'&&env.A4_OVERFLOW_DB){
  const current=await createWitnessedA4Reader(env.DB,env.A4_OVERFLOW_DB)(t);
  if(current.state==='error')return [];
  if(current.current)rows=projectOverflowA4(t,current.rows,now);
  if(current.pointer&&!rows)return [];
 }
 if(!rows){
  const data=await env.DB.prepare(`SELECT c.terminal,c.zone,c.observed_at AS observedAt,
   c.wait_time_minutes AS waitTimeMinutes,c.wait_time_raw AS waitTimeRaw
   FROM source_health h JOIN airport_congestion c ON c.terminal=? AND c.observed_at=h.last_event_at
   WHERE h.source_id=? AND h.status='LIVE' AND h.consecutive_failures=0
   AND h.last_retrieved_at=c.retrieved_at ORDER BY c.zone LIMIT 12`)
   .bind(t,t==='T1'?'INCHEON_DEPARTURE_CONGESTION':'INCHEON_DEPARTURE_CONGESTION_T2').all();
  if(!data.success)return [];
  rows=data.results as Record<string,unknown>[]??[];
 }
 return rows.map(r=>({...r,freshness:'LIVE',collectionStatus:'LIVE'} as QueueHeatReading));
}

// One SQLite object, isolated from public D1 and from the collector. The
// signing material is created once inside this object's input gate.
export class WaitAlerts {
 private sql:AlarmStorage['sql'];
 private keys!:Vapid;
 private fast:FastWaits;
 private recent=new Map<string,{until:number;n:number}>();
 constructor(private state:WaitState,private env:Bindings){
  this.fast=new FastWaits(state.storage,env.CHECKPOINT_SOURCE_KEY);
  this.sql=state.storage.sql;
  this.sql.exec(`CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,sub TEXT NOT NULL,scope TEXT NOT NULL,
   expires INTEGER NOT NULL,tested INTEGER DEFAULT 0,T1 INTEGER DEFAULT 0,T2 INTEGER DEFAULT 0,
   retryT1 INTEGER DEFAULT 0,retryT2 INTEGER DEFAULT 0);
   CREATE INDEX IF NOT EXISTS expires ON devices(expires);`);
  state.blockConcurrencyWhile(async()=>{
   const stored=await state.storage.get<Vapid>('vapid');
   this.keys=stored??newVapid();
   if(!stored)await state.storage.put('vapid',this.keys);
  });
 }
 private remove(id:string,sub:string){
  this.sql.exec('DELETE FROM devices WHERE id=? AND sub=?',id,sub);
 }
 // Fixed one-minute windows stay in insertion order. Evict on the next
 // request or existing alarm, including on an otherwise idle object.
 private expireLimits(now:number){
  for(const [key,record] of this.recent){
   if(record.until>now)break;
   this.recent.delete(key);
  }
 }
 private async deliver(sub:Device,message:string){
  try{return await sendPush(sub,message,this.keys);}catch{return 503;}
 }
 async fetch(request:Request){
  const now=Date.now();
  this.expireLimits(now);
  if(request.method==='GET'&&new URL(request.url).pathname==='/api/checkpoint-waits'){
   const batches=await Promise.all((['T1','T2'] as const).map(t=>this.fast.read(t)));
   const [t1,t2]=batches.map(b=>publicWaitBatch(b,Date.now()));
   return reply({health:{T1:t1.health,T2:t2.health},rows:[...t1.rows,...t2.rows],
    refreshMs:Math.max(30000,Math.min(tick,Math.min(...batches.map(b=>b.next))-Date.now()+1000))});
  }
  if(request.method==='GET')return reply({key:this.keys.publicKey});
  const client=hash(request.headers.get('cf-connecting-ip')??'local');
  const rate=this.recent.get(client);
  if(rate&&now<rate.until){if(++rate.n>50)return reply({},429);}
  else{
   if(this.recent.size>=2048)this.recent.delete(this.recent.keys().next().value!);
   this.recent.set(client,{until:now+60000,n:1});
  }
  const input=await request.json().catch(()=>null) as {action:string;device:unknown;scope:string}|null;
  const sub=parseDevice(input?.device);
  if(!sub||!input)return reply({},400);
  const {action,scope}=input;
  const id=hash(sub.endpoint),data=JSON.stringify(sub);
  const row=this.sql.exec<Row>('SELECT * FROM devices WHERE id=?',id).toArray()[0];
  if(row&&row.sub!==data)return reply({},403);
  if(action==='stop'){this.remove(id,data);return reply({scope:null});}
  if(action==='status')return reply(row&&row.expires>now?{scope:row.scope,expires:row.expires}:{scope:null});
  if(action==='test'&&row&&row.expires>now){
   if(now-row.tested<60000)return reply({},429);
   this.sql.exec('UPDATE devices SET tested=? WHERE id=?',now,id);
   const status=await this.deliver(sub,JSON.stringify({title:'코리테일 알림 테스트',body:'이 기기에서 출국장 대기 알림을 받을 수 있어요.',tag:'wait-test'}));
   if(status===410||status===404){this.remove(id,data);return reply({},410);}
   return status>=200&&status<300?reply({accepted:true}):reply({},503);
  }
  if(action!=='start'||!['T1','T2','all'].includes(scope))return reply({},400);
  try{
   await crypto.subtle.importKey('raw',new Uint8Array(Buffer.from(sub.keys.p256dh,'base64url')),{name:'ECDH',namedCurve:'P-256'},false,[]);
  }catch{return reply({},400);}
  if(!row){
   this.sql.exec('DELETE FROM devices WHERE expires<=?',now);
   if(Number(this.sql.exec('SELECT count(*) AS n FROM devices').one().n)>=limit)return reply({},503);
  }
  this.sql.exec(`INSERT INTO devices(id,sub,scope,expires) VALUES(?,?,?,?)
   ON CONFLICT(id) DO UPDATE SET scope=excluded.scope,expires=excluded.expires`,id,data,scope,now+lease);
  const next=await this.state.storage.getAlarm();
  if(next===null||next>now+tick||!row||row.scope!==scope||row.expires<=now)
   await this.state.storage.setAlarm(Math.min(next??Infinity,now+1500));
  return reply({scope,expires:now+lease});
 }
 async alarm(){
  const storage=this.state.storage,now=Date.now();
  this.expireLimits(now);
  await storage.setAlarm(now+tick);
  this.sql.exec('DELETE FROM devices WHERE expires<=?',now);
  if(!this.sql.exec('SELECT 1 FROM devices LIMIT 1').toArray().length){
   await storage.delete(['T1','T2']);
   if(!this.sql.exec('SELECT 1 FROM devices LIMIT 1').toArray().length)await storage.deleteAlarm();
   return;
  }
  let more=false;
  for(const t of ['T1','T2'] as const){
   const [base,fast]=await Promise.all([readings(this.env,t,now).catch(()=>[]),this.fast.read(t).catch(()=>null)]);
   const rows=fast?.rows.length&&Date.parse(fast.rows[0].observedAt)>Math.max(0,...base.map(r=>Date.parse(r.observedAt)))?fast.rows:base;
   const previous=await storage.get<Episode>(t);
   const event=observeWait(t,rows,now,previous);
   if(event===previous) {
    // Replaying a pending delivery requires a still-valid, unambiguous snapshot.
    const check=observeWait(t,rows,now);
    if(!event||check?.at!==event.at||check.zone!==event.zone||check.wait!==event.wait)continue;
   }else if(event)await storage.put(t,event);
   else await storage.delete(t);
   if(!event||now-event.at>HIGH_WAIT_FRESH_MS||event.at>now)continue;
   // t is one of two internal constants. Bound fan-out and retry transient failures.
   const pending=this.sql.exec<Row>(`SELECT * FROM devices WHERE scope IN ('all',?) AND ${t}<>?
     AND retry${t}<=? LIMIT 11`,t,event.start,now).toArray();
   more ||= pending.length>10;
   await Promise.all(pending.slice(0,10).map(async row=>{
    const status=await this.deliver(JSON.parse(row.sub),waitMessage(t,event));
    if(status===410||status===404)this.remove(row.id,row.sub);
    else if(status>=200&&status<300)
     this.sql.exec(`UPDATE devices SET ${t}=?,retry${t}=0 WHERE id=? AND sub=?`,event.start,row.id,row.sub);
    else this.sql.exec(`UPDATE devices SET retry${t}=? WHERE id=? AND sub=?`,now+tick,row.id,row.sub);
   }));
  }
  if(more)await storage.setAlarm(Date.now()+5000);
 }
}
