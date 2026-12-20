'use client';
import {serviceGuidePath} from '../lib/site-share';
import {useEffect,useRef,useState} from 'react';
import {GlanceIcon} from './glance-icons';

import type {Lang} from './retailpulse-data';

type Page='airport-glance'|'airport'|'airport-prepare'|'airport-countries'|'more';
const groups:[Page,[keyof typeof translations,string][]][]=[
 ['airport-glance',[['인천공항 한눈에',''],['내 근무 브리핑','insight=briefing'],['시간대별 분석','insight=rhythm'],['요일별 항공편','insight=weekday']]],
 ['airport',[['출국장 대기 시간','#airport-checkpoints-title'],['시간별 승객 예보','#airport-forecast-title'],['입국 현황','section=arrivals'],['항공편 조회','section=flights'],['매장·시설','section=mystore']]],
 ['airport-countries',[['국가별 출발 구역','mode=zones'],['국가별 출국 여객','mode=passengers'],['국가별 항공편','mode=flights']]],
 ['airport-prepare',[['다가오는 30일 일정','#focus-holidays'],['입국 면세 기준','#arrival-allowances'],['전체 준비 항목','']]],
 ['more',[['서비스 안내와 공지','']]]
];
const translations={
 '전체 메뉴':['All services','全部菜单','すべてのメニュー'],
 '전체 메뉴 닫기':['Close menu','关闭菜单','メニューを閉じる'],
 '서비스 바로가기':['Service links','服务导航','サービス一覧'],
 '인천공항 한눈에':['Incheon Airport at a glance','仁川机场一览','仁川空港の概要'],
 '내 근무 브리핑':['My shift briefing','我的班次简报','勤務ブリーフィング'],
 '시간대별 분석':['Departures by hour','分时段航班','時間帯別の出発便'],
 '요일별 항공편':['Flights by weekday','按星期查看航班','曜日別の便数'],
 '출국장 대기 시간':['Security wait times','出境安检等候时间','保安検査の待ち時間'],
 '시간별 승객 예보':['Hourly passenger forecast','每小时旅客预测','時間帯別の旅客予測'],
 '입국 현황':['Arrivals','入境情况','到着状況'],
 '항공편 조회':['Find a flight','航班查询','フライト検索'],
 '매장·시설':['Shops and facilities','商店与设施','店舗・施設'],
 '국가별 출발 구역':['Departure zones by country','各国出发区域','国別の出発エリア'],
 '국가별 출국 여객':['Passengers by country','各国出境旅客','国別の出国者数'],
 '국가별 항공편':['Flights by country','各国航班','国別の便数'],
 '다가오는 30일 일정':['Next 30 days','未来30天的日程','今後30日間の予定'],
 '입국 면세 기준':['Duty-free allowances','入境免税额度','入国時の免税範囲'],
 '전체 준비 항목':['All preparations','全部准备事项','準備項目一覧'],
 '서비스 안내와 공지':['Service information and notices','服务指南与公告','ご利用案内とお知らせ'],
} as const;
type DirectoryProps={lang:Lang;href:(page:Page)=>string;label:(page:Page)=>string};
const related=[[1,2],[0,2],[0,3],[0,4],[0,3]];

export function ServiceDirectory({lang,href,label}:DirectoryProps){
 const t=(key:keyof typeof translations)=>lang==='ko'?key:translations[key][lang==='en'?0:lang==='zh'?1:2];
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
 },[lang]);

 function column([page,items]:typeof groups[number]){
  const base=href(page);
  return <section key={page}><h3>{label(page)}</h3>
   {lang==='ko'&&page==='more'&&<a href={serviceGuidePath} onClick={close}>서비스 소개</a>}
   {lang==='ja'&&page==='airport-countries'?<a href={base}>{label(page)}</a>:items.map(([label,param])=>{
    if(lang==='ja'&&(param==='insight=rhythm'||param==='insight=weekday'||param==='#arrival-allowances'))return null;
    const suffix=!param||param.startsWith('#')?param:(base.includes('?')?'&':'?')+param;
    return <a href={base+suffix} key={label} onClick={close}>{t(label)}</a>;
   })}
  </section>;
 }
 return <>
  <button ref={trigger} type="button" className="kt-directory-button" aria-haspopup="dialog" aria-controls="kt-directory" aria-expanded={expanded} aria-label={t('전체 메뉴')}
   onClick={()=>{setActive(null);dialog.current?.showModal();setExpanded(true);}}>
   <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18" stroke="currentColor" strokeWidth="2"/></svg>
  </button>
  <div ref={panel} id="kt-flyout" data-group={active} hidden={active===null}>
   {active!==null&&<nav key={active} aria-label={label(groups[active][0])}>
    {[active,...related[active]].map(index=>column(groups[index]))}
   </nav>}
  </div>
  <dialog ref={dialog} id="kt-directory" aria-labelledby="kt-directory-title" onClose={()=>setExpanded(false)}
   onClick={e=>{if(e.target===dialog.current)close();}}>
   <div><div className="kt-directory-title"><h2 data-heading="section" id="kt-directory-title"><span className="heading-marker" aria-hidden="true"/> {t('전체 메뉴')}</h2>
    <button aria-label={t('전체 메뉴 닫기')} onClick={close}><GlanceIcon name="close" size={24}/></button></div>
    <nav aria-label={t('서비스 바로가기')}>{groups.map(column)}</nav></div>
  </dialog>
 </>;
}
