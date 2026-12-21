'use client';
import {useEffect,useRef,useState} from 'react';

import {SheetClose} from './glance-icons';
import {observeWait,waitMessage} from '../lib/wait-episode';
import type {QueueHeatReading} from '../lib/airport-queue-heat';
type Scope='all'|'T1'|'T2';
type Status={scope:Scope|null;expires?:number};
const json='/api/wait-alerts';
const labels={all:'전체',T1:'T1',T2:'T2'};
const decode=(s:string)=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),v=>v.charCodeAt(0));
async function request(action:string,device:PushSubscription,scope?:Scope):Promise<Status>{
 const res=await fetch(json,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,device,scope}),signal:AbortSignal.timeout(12000)});
 if(!res.ok)throw Error(String(res.status));
 return res.json();
}
export function WaitSettings({initial,rows,now}:{initial:Scope;rows:QueueHeatReading[];now:number}){
 const panel=useRef<HTMLDialogElement>(null);
 const [indicator,setIndicator]=useState('알림 확인');
 const [choice,setChoice]=useState(initial);
 const [current,setCurrent]=useState<Status>({scope:null});
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const [ready,setReady]=useState(false);
 const registration=useRef<ServiceWorkerRegistration|null>(null);
 const device=useRef<PushSubscription|null>(null);
 const key=useRef('');
 useEffect(()=>{
  let epoch=0;
  async function refresh(){
   if(document.hidden||panel.current?.open)return;
   const id=++epoch;
   const show=(v:string)=>{if(id===epoch&&!panel.current?.open)setIndicator(v)};
   if(!('Notification' in window)||!('serviceWorker' in navigator)||Notification.permission!=='granted'){
    show('Notification' in window&&Notification.permission==='denied'?'알림 차단':'알림 OFF');return;
   }
   try{
    const reg=await navigator.serviceWorker.getRegistration('/');
    const sub=await reg?.pushManager.getSubscription();
    const saved=sub?await request('status',sub):null;
    show(saved?.scope?'알림 ON':'알림 OFF');
   }catch{show('알림 확인')}
  }
  void refresh();
  document.addEventListener('visibilitychange',refresh);
  const target=location.hash==='#wait-settings'?'wait-settings':location.hash==='#kt-checkpoints'?'kt-checkpoints':null;
  if(target)document.getElementById(target)?.scrollIntoView({block:'center'});
  return ()=>{epoch++;document.removeEventListener('visibilitychange',refresh)};
 },[]);
 async function prepare(){
  if(busy)return;
  if(!matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches&&!(navigator as Navigator&{standalone?:boolean}).standalone&&!/Android/i.test(navigator.userAgent)){
   setMessage('브라우저에서 홈 화면에 추가한 뒤 코리테일 아이콘으로 열어 주세요. iPhone은 iOS 16.4 이상에서 받을 수 있어요.');
   return;
  }
  if(!isSecureContext||!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){
   setMessage('이 기기에서는 웹 알림을 지원하지 않아요. 지원하는 브라우저에서 홈 화면에 추가해 주세요.');
   return;
  }
  setBusy(true);setReady(false);setMessage('');
  try{
   const res=await fetch(json,{cache:'no-store',signal:AbortSignal.timeout(9000)});
   if(!res.ok)throw Error();
   key.current=(await res.json()).key;
   if(decode(key.current).length!==65)throw Error();
   await navigator.serviceWorker.register('/wait-push.js',{scope:'/'});
   const reg=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(reject,10000))]);
   registration.current=reg;
   const sub=device.current=await reg.pushManager.getSubscription();
   const status=sub?await request('status',sub):{scope:null};
   setIndicator(Notification.permission==='denied'?'알림 차단':status.scope&&Notification.permission==='granted'?'알림 ON':'알림 OFF');
   setCurrent(status);
   setChoice(status.scope??initial);
   setReady(true);
   if(Notification.permission==='denied')setMessage('기기 설정에서 코리테일 알림을 허용한 뒤 다시 열어 주세요.');
  }catch{setIndicator('알림 확인');setMessage('알림 설정을 확인하지 못했어요. 연결을 확인하고 다시 열어 주세요.');}
  finally{setBusy(false);}
 }
 async function act(action:'start'|'stop'|'test'){
  const reg=registration.current;
  if(!reg||busy)return;
  setBusy(true);setMessage('');
  try{
   let sub=device.current;
   if(action==='start'){
    if(Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted'){
     setIndicator(Notification.permission==='denied'?'알림 차단':'알림 OFF');setMessage('알림이 허용되지 않았어요. 기기 설정에서 코리테일 알림을 허용해 주세요.');return;
    }
    const existing=sub?.options?.applicationServerKey;
    if(sub&&existing&&Array.from(new Uint8Array(existing)).join()!==Array.from(decode(key.current)).join()){
     if(!await sub.unsubscribe())throw Error('subscription');
     device.current=sub=null;
    }
    sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decode(key.current)});
    device.current=sub;
   }
   if(!sub)throw Error();
   const status=await request(action,sub,choice);
   if(action==='test'){setMessage('전송 요청을 접수했어요. 알림 센터를 확인해 주세요.');return;}
   setIndicator(Notification.permission==='denied'?'알림 차단':status.scope&&Notification.permission==='granted'?'알림 ON':'알림 OFF');
   setCurrent(status);
   if(action==='stop'){
    await sub.unsubscribe().catch(()=>false);device.current=null;
    setMessage('이 기기의 알림을 해제했어요.');
   }else setMessage('저장했어요. 테스트 알림을 확인해 보세요.');
  }catch(error){
   if(error instanceof Error&&error.message==='410'){
    await device.current?.unsubscribe().catch(()=>false);device.current=null;
    setIndicator('알림 OFF');setCurrent({scope:null});setMessage('기기 등록이 만료됐어요. 알림을 다시 신청해 주세요.');
   }else if(error instanceof Error&&error.message==='429')setMessage('1분 뒤 다시 시도해 주세요.');
   else{setIndicator('알림 확인');setReady(false);setMessage('요청을 확인하지 못했어요. 다시 확인해 주세요.')}
  }finally{setBusy(false);}
 }
 const allowed=ready&&typeof Notification!=='undefined'&&Notification.permission==='granted';
 const on=!!current.scope&&allowed;
 const changed=on&&current.scope!==choice;
 const active=ready?(['T1','T2'] as const).flatMap(t=>{
  if(choice!=='all'&&choice!==t)return [];
  const event=observeWait(t,rows,now);
  return event?[JSON.parse(waitMessage(t,event)) as {title:string;body:string}]:[];
 }):[];
 const preview=active[0];
 return <>
  <button id="wait-settings" type="button" className="kr-bell" data-on={indicator==='알림 ON'} aria-haspopup="dialog"
   onClick={()=>{panel.current?.showModal();panel.current?.querySelector('h2')?.focus({preventScroll:true});void prepare()}}>
   <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M5 10a7 7 0 0 1 14 0l2 8H3zM9 20q3 4 6 0M12 1v2"/></svg>{indicator}
  </button>
  <dialog className="kr-modal" ref={panel} aria-label="출국장 알림" onClick={e=>{if(e.target===panel.current)panel.current.close()}}>
   <div className="kr-page kr-settings">
    <div className="kr-head"><h2 tabIndex={-1} data-heading="subsection"><span className="heading-marker" aria-hidden="true"/>출국장 알림</h2><SheetClose onClose={()=>panel.current?.close()}/></div>
    <div className="kr-scroll">
     <section className="kr-hero" data-on={on}><i className="kr-pass"/><div><strong>{ready?on?'45분 초과 알림 ON':'대기 알림 OFF':'알림 설정'}</strong><p>한 곳이라도 45분을 넘으면 혼잡이 이어지는 동안 한 번 알려드려요.</p></div></section>
     {ready&&<>
      <section className="kr-card kr-line"><strong>45분 초과 알림</strong>
       <button type="button" role="switch" aria-label="45분 초과 알림" aria-checked={on} disabled={busy} onClick={()=>void act(on?'stop':'start')}>{on?'ON':'OFF'}<i/></button></section>
      <section className="kr-card"><strong>알림 받을 터미널</strong><div className="kr-tabs" aria-label="터미널 선택" role="group">
       {(['all','T1','T2'] as const).map(k=><button key={k} aria-pressed={choice===k} disabled={busy} onClick={()=>setChoice(k)}>{labels[k]}</button>)}</div>
       {current.scope&&current.expires&&<small>저장된 설정 · {labels[current.scope]} · {new Date(current.expires).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})} 만료</small>}
      </section>
      <section className="kr-card"><strong>알림 미리보기</strong><p>{preview?.title??(choice==='all'?'T1 또는 T2':choice)+' 출국장 대기 45분 초과'}</p><small>{preview?.body??'대기 구역 · 대기 시간 · 관측 시각'}</small></section>
      <p className="kr-fine">구독 정보와 터미널을 90일간 저장해요. 끄면 삭제해요. <a href="/privacy" target="_blank" rel="noopener noreferrer">개인정보 안내</a></p>
     </>}
     <p role="status">{busy?'확인 중':message}</p>
     {ready&&on&&!changed&&<button className="kr-renew" disabled={busy} onClick={()=>void act('start')}>90일 연장</button>}
     {ready&&current.scope&&!allowed&&<button disabled={busy} onClick={()=>void act('stop')}>기존 구독 해제</button>}
    </div>
    <button className="kr-cta" disabled={busy} onClick={()=>void (!ready?prepare():act(on&&!changed?'test':'start'))}>{!ready?'다시 확인':changed?'터미널 변경 저장':on?'테스트 알림 보내기':'알림 받기'}</button>
   </div>
  </dialog>
 </>;
}
