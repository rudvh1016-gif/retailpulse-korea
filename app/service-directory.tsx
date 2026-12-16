'use client';
import {useEffect,useRef,useState} from 'react';
import {GlanceIcon} from './glance-icons';

type Page='airport-glance'|'airport'|'airport-prepare'|'airport-countries'|'more';
const groups:[string,Page,[string,string][]][]=[
 ['한눈에','airport-glance',[['인천공항 한눈에',''],['내 근무 브리핑','insight=briefing'],['시간대별 분석','insight=rhythm'],['요일별 항공편','insight=weekday']]],
 ['공항현황','airport',[['출국장 대기 시간','#airport-checkpoints-title'],['시간별 승객 예보','#airport-forecast-title'],['입국 현황','section=arrivals'],['항공편 조회','section=flights'],['매장·시설','section=mystore']]],
 ['국가별 흐름','airport-countries',[['국가별 출발 구역','mode=zones'],['국가별 출국 여객','mode=passengers'],['국가별 항공편','mode=flights']]],
 ['미리 준비','airport-prepare',[['다가오는 30일 일정','#focus-holidays'],['입국 면세 기준','#arrival-allowances'],['전체 준비 항목','']]],
 ['더보기','more',[['서비스 안내와 공지','']]]
];
type DirectoryProps={href:(page:Page)=>string};
const related=[[1,2],[0,2],[0,3],[0,4],[0,3]];

export function ServiceDirectory({href}:DirectoryProps){
 const dialog=useRef<HTMLDialogElement>(null);
 const trigger=useRef<HTMLButtonElement>(null);
 const panel=useRef<HTMLDivElement>(null);
 const [expanded,setExpanded]=useState(false);
 const [active,setActive]=useState<number|null>(null);
 const close=()=>{setActive(null);dialog.current?.close();};

 useEffect(()=>{
  const bar=trigger.current?.closest('.topbar');
  const nav=bar?.querySelector<HTMLElement>('.top-nav');
  const sheet=panel.current;
  if(!bar||!nav||!sheet)return;
  const links=Array.from(nav.querySelectorAll('a'));
  const desktop=matchMedia('(min-width:821px)');
  let timer:number|undefined;
  let closing:Animation|undefined;
  const cancel=()=>{window.clearTimeout(timer);closing?.cancel();closing=undefined;};
  const hide=()=>{cancel();setActive(null);};
  const leave=()=>{
   cancel();
   timer=window.setTimeout(()=>{
    if(sheet.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches)return hide();
    const exit=sheet.animate([{clipPath:'inset(0)'},{clipPath:'inset(0 0 100%)'}],{duration:210,easing:'ease-in'});
    exit.onfinish=hide;
    closing=exit;
   },140);
  };
  const show=(index:number)=>{
   cancel();
   if(!desktop.matches||!nav.offsetWidth||dialog.current?.open)return;
   sheet.style.top=Math.round(bar.getBoundingClientRect().bottom)+'px';
   setActive(index);
  };
  const over=(event:PointerEvent)=>{
   if(event.pointerType!=='mouse')return;
   const index=links.indexOf((event.target as Element).closest('a')!);
   if(index<0)return;
   cancel();
   if(sheet.dataset.group===String(index))return;
   timer=window.setTimeout(()=>show(index),sheet.hidden?110:45);
  };
  const keys=(event:KeyboardEvent)=>{
   const index=links.indexOf(event.target as HTMLAnchorElement);
   if(index>=0&&event.key==='ArrowDown'){
    event.preventDefault();show(index);
    requestAnimationFrame(()=>sheet.querySelector('a')?.focus());
   }else if(event.key==='Escape'&&!sheet.hidden){
    if(sheet.contains(document.activeElement))links[Number(sheet.dataset.group)]?.focus();
    hide();
   }
  };
  const outside=(event:Event)=>{
   if(!sheet.contains(event.target as Node)&&!nav.contains(event.target as Node))hide();
  };
  nav.addEventListener('pointerover',over);
  nav.addEventListener('pointerleave',leave);
  nav.addEventListener('click',hide);
  sheet.addEventListener('pointerenter',cancel);
  sheet.addEventListener('pointerleave',leave);
  document.addEventListener('keydown',keys);
  document.addEventListener('focusin',outside);
  document.addEventListener('pointerdown',outside);
  window.addEventListener('resize',hide);
  window.addEventListener('scroll',hide);
  return ()=>{
   cancel();
   nav.removeEventListener('pointerover',over);
   nav.removeEventListener('pointerleave',leave);
   nav.removeEventListener('click',hide);
   sheet.removeEventListener('pointerenter',cancel);
   sheet.removeEventListener('pointerleave',leave);
   document.removeEventListener('keydown',keys);
   document.removeEventListener('focusin',outside);
   document.removeEventListener('pointerdown',outside);
   window.removeEventListener('resize',hide);
   window.removeEventListener('scroll',hide);
  };
 },[]);

 function column([title,page,items]:typeof groups[number]){
  const base=href(page);
  return <section key={page}><h3>{title}</h3>
   {page==='more'&&<a href="/service-guide.html" onClick={close}>서비스 소개</a>}
   {items.map(([label,param])=>{
    const suffix=!param||param.startsWith('#')?param:(base.includes('?')?'&':'?')+param;
    return <a href={base+suffix} key={label} onClick={close}>{label}</a>;
   })}
  </section>;
 }
 return <>
  <button ref={trigger} type="button" className="kt-directory-button" aria-haspopup="dialog" aria-controls="kt-directory" aria-expanded={expanded} aria-label="전체 메뉴"
   onClick={()=>{setActive(null);dialog.current?.showModal();setExpanded(true);}}>
   <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18" stroke="currentColor" strokeWidth="2"/></svg>
  </button>
  <div ref={panel} id="kt-flyout" data-group={active} hidden={active===null}>
   {active!==null&&<nav key={active} aria-label={groups[active][0]+' 바로가기'}>
    {[active,...related[active]].map(index=>column(groups[index]))}
   </nav>}
  </div>
  <dialog ref={dialog} id="kt-directory" aria-labelledby="kt-directory-title" onClose={()=>setExpanded(false)}
   onClick={e=>{if(e.target===dialog.current)close();}}>
   <div><div className="kt-directory-title"><h2 data-heading="section" id="kt-directory-title"><span className="heading-marker" aria-hidden="true"/>전체 메뉴</h2>
    <button aria-label="전체 메뉴 닫기" onClick={close}><GlanceIcon name="close" size={24}/></button></div>
    <nav aria-label="서비스 바로가기">{groups.map(column)}</nav></div>
  </dialog>
 </>;
}
