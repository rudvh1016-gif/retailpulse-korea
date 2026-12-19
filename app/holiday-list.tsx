'use client';
import {createContext,useContext,useEffect,useRef,useState} from 'react';
import dynamic from 'next/dynamic';
import type {Lang} from './retailpulse-data';
import {chineseText} from '../lib/chinese-ui';

const FocusLanguage=createContext<Lang>('ko');
function CalendarPlaceholder({lang:provided}:{lang?:Lang}){const inherited=useContext(FocusLanguage),lang=provided??inherited;return <section id="focus-holidays" className="focus-calendar" aria-busy="true"><div className="focus-section-heading"><div><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"다가오는 국가별 휴일")}</h2><p>{chineseText(lang,"일정 불러오는 중")}</p></div></div></section>;}
const DetailedHolidayList=dynamic(()=>import('./airport-focus-holidays'),{ssr:false,loading:()=> <CalendarPlaceholder/>});
export function HolidayList(props:{full?:boolean;onMore?:()=>void;lang?:Lang}){
 const [ready,setReady]=useState(Boolean(props.full)),host=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(props.full||ready||!host.current)return;
  if(!('IntersectionObserver' in window)){const frame=requestAnimationFrame(()=>setReady(true));return()=>cancelAnimationFrame(frame);}
  const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setReady(true);observer.disconnect();}},{rootMargin:'240px'});
  observer.observe(host.current);return()=>observer.disconnect();
 },[props.full,ready]);
 return <div ref={host} className="focus-calendar-deferred">{props.full||ready?<FocusLanguage.Provider value={props.lang??'ko'}><DetailedHolidayList {...props}/></FocusLanguage.Provider>:<CalendarPlaceholder lang={props.lang}/>}</div>;
}
