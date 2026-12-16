'use client';
import {useRef,useState} from 'react';
import {GlanceIcon} from './glance-icons';

type Page='airport-glance'|'airport'|'airport-prepare'|'airport-countries'|'more';
const groups:[string,Page,[string,string][]][]=[
 ['한눈에','airport-glance',[['인천공항 한눈에',''],['내 근무 브리핑','insight=briefing'],['시간대별 분석','insight=rhythm'],['요일별 항공편','insight=weekday']]],
 ['공항현황','airport',[['출국장 대기 시간','#airport-checkpoints-title'],['시간별 승객 예보','#airport-forecast-title'],['입국 현황','section=arrivals'],['항공편 조회','section=flights'],['매장·시설','section=mystore']]],
 ['국가별 흐름','airport-countries',[['국가별 출발 구역','mode=zones'],['국가별 출국 여객','mode=passengers'],['국가별 항공편','mode=flights']]],
 ['미리 준비','airport-prepare',[['다가오는 30일 일정','#focus-holidays'],['입국 면세 기준','#arrival-allowances'],['전체 준비 항목','']]],
 ['더보기','more',[['서비스 안내와 공지','']]]
];
export function ServiceDirectory({href}:{href:(page:Page)=>string}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [expanded,setExpanded]=useState(false);
 const close=()=>dialog.current?.close();
 return <>
  <button type="button" className="kt-directory-button" aria-haspopup="dialog" aria-controls="kt-directory" aria-expanded={expanded} aria-label="전체 메뉴"
   onClick={()=>{dialog.current?.showModal();setExpanded(true);}}>
   <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18" stroke="currentColor" strokeWidth="2"/></svg>
  </button>
  <dialog ref={dialog} id="kt-directory" aria-labelledby="kt-directory-title" onClose={()=>setExpanded(false)}
   onClick={e=>{if(e.target===dialog.current)close();}}>
   <div><div className="kt-directory-title"><h2 data-heading="section" id="kt-directory-title"><span className="heading-marker" aria-hidden="true"/>전체 메뉴</h2>
    <button aria-label="전체 메뉴 닫기" onClick={close}><GlanceIcon name="close" size={24}/></button></div>
    <nav aria-label="서비스 바로가기">{groups.map(([title,page,items])=>{
     const base=href(page);
     return <section key={page}><h3>{title}</h3>{page==='more'&&<a href="/service-guide.html" onClick={close}>서비스 소개</a>}{items.map(([label,param])=>{
      const suffix=!param||param.startsWith('#')?param:(base.includes('?')?'&':'?')+param;
      return <a href={base+suffix} key={label} onClick={close}>{label}</a>;
     })}</section>;
    })}</nav></div>
  </dialog>
 </>;
}
