'use client';
import {serviceGuidePath} from '../lib/site-share';
import {useLayoutEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {NOTICE_WEEK_MS,noticeDeadline,isShiftShortcut,UPDATE_NOTICE_TITLE,UPDATE_NOTICE_OPEN_EVENT,UPDATE_NOTICE_SESSION_KEY,UPDATE_NOTICE_UNTIL_KEY} from '../lib/update-notice-preference';
import {deviceAirportScope} from '../lib/airport-scope-preference';
import {integrationDay} from '../lib/t2-integration';
import {CounterGuide,t2Title,t2Subtitle} from './t2-integration';
import './t2-integration.css';
import './update-notice.css';
import {GlanceIcon} from './glance-icons';
import ReferenceChangeNotices from './reference-change-notices';

// One feature, one short change, one destination. Detailed figures belong on the linked screen.
const copy={
 ko:{waits:['출국장 대기 시간','운영 중인 출국장을 대기가 긴 순으로 정리했어요','출국장 대기 시간 보기'],close:'닫기',week:'일주일 동안 안 보기'},
 en:{brief:['My shift briefing','Save your shift to see tomorrow’s busy and quiet hours.','View briefing'],
     waits:['Departure hall waits','Open checkpoints are listed by longest wait first.','View waits'],close:'Close',week:'Hide for one week'},
 zh:{brief:['我的当班简报','保存班次后，可查看明天的繁忙和空闲时段。','查看简报'],
     waits:['出境等候时间','开放的出境区按等候时间从长到短排列。','查看等候时间'],close:'关闭',week:'一周内不再显示'},
 ja:{brief:['勤務ブリーフィング','勤務時間を保存すると、明日の混雑する時間と空いている時間がわかります。','ブリーフィングを見る'],
     waits:['出国場の待ち時間','利用できる出国場を待ち時間が長い順に並べました。','待ち時間を見る'],close:'閉じる',week:'1週間表示しない'},
} as const;

function NoticeRow({item,icon,href,copy,onNavigate}:{item:string;icon:'tasks'|'hourly'|'clock'|'board';href:string;copy:readonly [string,string|null,string];onNavigate:()=>void}){
 const [label,change,action]=copy;
 const content=<><span className="notice-symbol"><GlanceIcon name={icon} size={21}/></span>
   <div><h3>{label}</h3>{change&&<p id={'notice-'+item}>{change}</p>}</div><GlanceIcon name="right" size={15}/></>;
 const attrs={href,onClick:onNavigate,'aria-label':action+' →','aria-describedby':change?'notice-'+item:undefined};
 return <section data-notice-item={item}>{item==='shift-briefing'?<Link {...attrs} prefetch={false}>{content}</Link>:
   <a {...attrs}>{content}</a>}</section>;
}

export default function UpdateNotice({lang}:{lang:string}){
 const preview=usePathname()?.endsWith('/airport-focus-preview')??false;
 const locale=lang.startsWith('zh')?'zh':lang==='en'?'en':lang==='ja'?'ja':'ko',c=copy[locale];
 const focusNotice=preview||locale==='ko';
 const calendarHref=preview?`/${locale}/airport-focus-preview?view=prepare`:`/${locale}/airport-prepare`;
 const allowanceHref=preview?`/${locale}/airport-focus-preview?view=prepare&section=arrival#arrival-allowances`:`/${locale}/airport-prepare#arrival-allowances`;
 const [change,setChange]=useState<ReturnType<typeof integrationDay>>(null);
 const dialog=useRef<HTMLDialogElement>(null),dismiss=useRef<(week:boolean)=>void>(()=>{});
 useLayoutEffect(()=>{
  const node=dialog.current;if(!node)return;
  let timer:number|undefined,sessionFallback=false,explicitOpen=false,untilFallback:string|null=null,restore:(()=>void)|null=null;
  const read=(storage:'sessionStorage'|'localStorage',key:string,fallback:string|null)=>{try{return window[storage].getItem(key)??fallback;}catch{return fallback;}};
  const unlock=()=>{restore?.();restore=null;};
  const close=()=>{if(node.open){node.close();setChange(null);}unlock();};
  const reconcile=()=>{
   window.clearTimeout(timer);
   if(!explicitOpen&&document.documentElement.dataset.koretailIntro){close();return;}
   if(!explicitOpen&&isShiftShortcut(window.location.pathname,window.location.search)){close();return;}
   const until=noticeDeadline(read('localStorage',UPDATE_NOTICE_UNTIL_KEY,untilFallback),Date.now());
   if(!explicitOpen&&read('sessionStorage','koretail:service-guide:session',null)==='1'){close();return;}
   if(!explicitOpen&&read('sessionStorage',UPDATE_NOTICE_SESSION_KEY,sessionFallback?'1':null)==='1'){close();return;}
   if(!explicitOpen&&until){close();timer=window.setTimeout(reconcile,Math.min(until-Date.now(),2_147_483_647));return;}
   if(node.open)return;
   // More's place link describes the saved store, which can differ from the selected tab.
   const {pathname,search}=window.location;
   const storeLink=/\/(more|business)\/?$/.test(pathname)&&new URLSearchParams(search).has('place');
   const scope=deviceAirportScope(window.history.state,storeLink?'':search);
   setChange(integrationDay(null,Date.now(),scope));
   const root=document.documentElement,body=document.body,oldRoot=root.style.overflow,oldBody=body.style.overflow;
   root.style.overflow='hidden';body.style.overflow='hidden';
   restore=()=>{root.style.overflow=oldRoot;body.style.overflow=oldBody;};
   node.showModal();
   node.querySelector('.update-notice-items')?.scrollTo(0,0);
   node.querySelector<HTMLElement>('#update-notice-title')?.focus({preventScroll:true});
  };
  dismiss.current=(week)=>{
   explicitOpen=false;
   if(week){sessionFallback=false;untilFallback=String(Date.now()+NOTICE_WEEK_MS);try{localStorage.setItem(UPDATE_NOTICE_UNTIL_KEY,untilFallback);sessionStorage.removeItem(UPDATE_NOTICE_SESSION_KEY);}catch{}close();reconcile();}
   else{sessionFallback=true;try{sessionStorage.setItem(UPDATE_NOTICE_SESSION_KEY,'1');}catch{}close();}
  };
  const storage=(event:StorageEvent)=>{if(event.key===UPDATE_NOTICE_UNTIL_KEY||event.key===null){untilFallback=event.newValue;reconcile();}};
  const focus=()=>reconcile();
  // Viewing on demand is temporary: do not erase the saved snooze or any preferences.
  const reopen=()=>{explicitOpen=true;reconcile();};
  window.addEventListener('storage',storage);window.addEventListener('focus',focus);window.addEventListener(UPDATE_NOTICE_OPEN_EVENT,reopen);
  reconcile(); // First hydration: no display-delay timer, network call or analytics event.
  return()=>{window.clearTimeout(timer);window.removeEventListener('storage',storage);window.removeEventListener('focus',focus);window.removeEventListener(UPDATE_NOTICE_OPEN_EVENT,reopen);close();dismiss.current=()=>{};};
 },[]);
 return <dialog ref={dialog} className="update-notice" aria-labelledby="update-notice-title" aria-modal="true" onCancel={event=>{event.preventDefault();dismiss.current(false);}} onKeyDown={event=>{
  if(event.key!=='Tab')return;
  const items=event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],summary'),first=items[0],last=items[items.length-1];
  if(event.shiftKey&&(document.activeElement===first||document.activeElement?.id==='update-notice-title')){event.preventDefault();last?.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
 }}>
  <div className="update-notice-top">
   <h2 data-heading="section" id="update-notice-title" tabIndex={-1}><span className="heading-marker" aria-hidden="true"/>{UPDATE_NOTICE_TITLE[locale]}</h2>
   <time dateTime="2026-12-16">{locale==='ko'?'2026년 12월 16일':'2026. 12. 16.'}</time>
  </div>
  <div className="update-notice-items">
   <div className="notice-logo">
    <span className="notice-symbol" aria-hidden="true"/>
    <div><h3>{{ko:'앱 아이콘이 바뀌었어요',en:'New app icon',zh:'新应用图标',ja:'新しいアプリアイコン'}[locale]}</h3>
     <p>{{ko:'코리테일 웹앱을 새로 설치하면 홈 화면에 새 로고가 표시돼요',en:'Install the web app again to see the new icon on your Home Screen.',zh:'重新安装网页应用，即可在主屏幕上看到新图标。',ja:'ウェブアプリを再インストールすると、ホーム画面に新しいアイコンが表示されます。'}[locale]}</p></div>
   </div>
   {locale==='ko'&&change&&<details className="notice-t2" data-notice-item="t2-integration">
    <summary>
     <span className="notice-symbol" translate="no">T2</span>
     <span><strong>{t2Title}</strong><span>{t2Subtitle}</span></span>
     <GlanceIcon name="down" size={15}/>
    </summary>
    <div className="t2-guide"><CounterGuide change={change}/></div>
   </details>}
   {locale==='ko'&&<NoticeRow item="service-guide" icon="board" href={serviceGuidePath}
     copy={['서비스 소개',null,'서비스 소개 보기']} onNavigate={()=>dismiss.current(false)}/>}
   <NoticeRow item="checkpoint-waits" icon="clock" href={`/${locale}/airport#airport-checkpoints-title`} copy={c.waits} onNavigate={()=>dismiss.current(false)}/>
   {'brief' in c&&<NoticeRow item="shift-briefing" icon="tasks" href={`/${locale}?insight=briefing`} copy={c.brief} onNavigate={()=>dismiss.current(false)}/>}
   {locale==='ko'&&<NoticeRow item="monthly-passengers" icon="hourly" href="/ko/airport-countries?mode=passengers#airport-route-passengers"
     copy={['국가별 출발 여객','11월 출발 여객 수를 목적지별로 추가했어요','국가별 실적 보기']} onNavigate={()=>dismiss.current(false)}/>}
   {focusNotice&&<ReferenceChangeNotices dialog={dialog} calendarHref={calendarHref} allowanceHref={allowanceHref} onNavigate={()=>dismiss.current(false)}/>}
  </div>
  <footer><button type="button" className="update-notice-week" onClick={()=>dismiss.current(true)}>{c.week}</button><button type="button" className="update-notice-close" onClick={()=>dismiss.current(false)}>{c.close}</button></footer>
 </dialog>;
}

