'use client';
import {useRef,useState} from 'react';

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
export function WaitSettings({initial}:{initial:Scope}){
 const [choice,setChoice]=useState(initial);
 const [current,setCurrent]=useState<Status>({scope:null});
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const [ready,setReady]=useState(false);
 const registration=useRef<ServiceWorkerRegistration|null>(null);
 const device=useRef<PushSubscription|null>(null);
 const key=useRef('');
 async function prepare(){
  if(busy)return;
  if(!(matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone)){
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
   setCurrent(status);
   setChoice(status.scope??initial);
   setReady(true);
   if(Notification.permission==='denied')setMessage('기기 설정에서 코리테일 알림을 허용한 뒤 다시 열어 주세요.');
  }catch{setMessage('알림 설정을 확인하지 못했어요. 연결을 확인하고 다시 열어 주세요.');}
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
     setMessage('알림이 허용되지 않았어요. 기기 설정에서 코리테일 알림을 허용해 주세요.');return;
    }
    sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decode(key.current)});
    device.current=sub;
   }
   if(!sub)throw Error();
   const status=await request(action,sub,choice);
   if(action==='test'){setMessage('테스트 요청이 접수됐어요. 이 기기의 알림 센터를 확인해 주세요.');return;}
   setCurrent(status);
   if(action==='stop'){
    await sub.unsubscribe().catch(()=>false);device.current=null;
    setMessage('이 기기의 알림을 해제했어요.');
   }else setMessage('저장했어요. 테스트 알림으로 수신을 확인할 수 있어요.');
  }catch(error){
   if(error instanceof Error&&error.message==='410'){
    await device.current?.unsubscribe().catch(()=>false);device.current=null;
    setCurrent({scope:null});setMessage('기기 등록이 만료됐어요. 알림을 다시 신청해 주세요.');
   }else setMessage(error instanceof Error&&error.message==='429'?'1분 뒤 다시 시도해 주세요.':'요청을 확인하지 못했어요. 알림 설정을 다시 열어 주세요.');
  }finally{setBusy(false);}
 }
 return <details className="wait-settings" id="wait-settings" onToggle={e=>{if(e.currentTarget.open)void prepare();}}>
  <summary>출국장 대기 45분 초과 알림<span>{current.scope?labels[current.scope]+' 수신 중':'설정'}</span></summary>
  <p className="home-checkpoint-note">선택한 터미널에서 한 곳이라도 45분을 넘으면 알려 드려요. 혼잡이 이어지는 동안은 한 번만 보내요.</p>
  {ready&&<>
   <div className="wait-scopes" role="group" aria-label="알림 터미널">
    {(['all','T1','T2'] as const).map(s=><button key={s} type="button" disabled={busy} aria-pressed={choice===s} onClick={()=>setChoice(s)}>{labels[s]}</button>)}
   </div>
   <p className="home-checkpoint-note">알림을 신청하면 이 기기의 구독 정보와 터미널을 90일간 저장해요. 알림을 끄면 삭제해요. <a href="/privacy" target="_blank" rel="noopener noreferrer">개인정보 안내</a></p>
   {current.scope&&current.expires&&<p className="home-checkpoint-note">{labels[current.scope]} 알림 · {new Date(current.expires).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})} 만료 예정</p>}
   <div className="wait-actions">
    <button type="button" disabled={busy} onClick={()=>void act('start')}>{!current.scope?'알림 받기':choice===current.scope?'90일 연장':'변경 저장'}</button>
    {current.scope&&<><button type="button" disabled={busy} onClick={()=>void act('test')}>테스트 알림</button>
     <button type="button" disabled={busy} onClick={()=>void act('stop')}>알림 끄기</button></>}
   </div>
  </>}
  <div className="home-checkpoint-note" role="status">{busy?'확인 중':message}</div>
 </details>;
}
