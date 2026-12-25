'use client';

import {useIPhoneClient} from './use-iphone-client';
import {isKoretailIPhone} from '../lib/personal-analytics';
import {useEffect, useRef, useState} from 'react';
import {serviceGuidePath} from '../lib/site-share';
import type {DutyFreeRecent} from '../lib/duty-free-recent';
import {GlanceIcon} from './glance-icons';
import './commute.css';

const tools = [
 ['store','우리 매장','탑승구 변경 확인하고 교대 메모 남기기'],
 ['brief','달러 계산기','할인한 달러 가격을 원화로 계산하기'],
 ['day','공항 첫 출근','출입증·가방 점검과 첫날 상황별 대처']
] as const;
type Tool = typeof tools[number][0];
type Comparison = {index:number;mode:boolean;recent:DutyFreeRecent};
const assets = ["/commute/tools.css?v=9","/commute/tools.mjs?v=9.1","/commute/chart.mjs"];
const scene = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1,viewport-fit=cover">
<link rel="stylesheet" href="${assets[0]}"><title>출근 치트키</title></head><body>
<a class="skip" href="#main">본문으로</a><header id="hdr"></header><main id="main" tabindex="-1"></main><nav id="navbar" aria-label="하단 메뉴"></nav><dialog id="dialog" aria-labelledby="sheetTitle"></dialog><div id="toasts" aria-live="polite"></div>
<template id="terminal"><img class="scenePhoto" src="/commute/kori1.webp" width="512" height="512" alt=""></template>
<template id="storeArt"><img class="scenePhoto" src="/commute/kori0.webp" width="512" height="512" alt=""></template>
<template id="badge"><img class="firstPhoto" src="/commute/kori2.webp" width="512" height="512" alt=""></template>
<script type="module" src="${assets[1]}"></script></body></html>`;

function openTool(kind:Tool, comparison?:Comparison){
 const host=document.createElement('dialog'),frame=document.createElement('iframe');
 host.id='kr-tools-v5';
 frame.title=tools.find(t=>t[0]===kind)![1];
 host.setAttribute('aria-label',frame.title);
 const focus=document.activeElement,previous=document.documentElement.style.overflow;
 const close=()=>host.close();
 const loading=document.createElement('button');
 loading.className='kr-opening';loading.textContent=frame.title+' 여는 중 · 닫기';loading.onclick=close;
 const failure=()=>{
  if(!host.open||!frame.isConnected||!loading.isConnected)return;
  loading.textContent='다시 열기';
  loading.onclick=()=>{host.addEventListener('close',()=>openTool(kind,comparison),{once:true});close()};
  const back=document.createElement('button');
  back.textContent='홈으로';back.className='kr-opening kr-home';back.onclick=close;
  host.replaceChildren(loading,back);
 };
 const timer=setTimeout(failure,8000);
 const send=(data:object)=>{if(host.open&&frame.isConnected)frame.contentWindow?.postMessage(data,location.origin)};
 const loader=import('./commute-load');
 const needsLive=kind==='store'||(kind==='brief'&&!comparison);
 let booted=false;
 const boot=async()=>{
  if(booted||!host.open)return;
  booted=true;
  const {loadCommute}=await loader;
  const local=await loadCommute(kind,comparison?.recent,true);
  send({...local,entry:kind,index:comparison?.index??0,mode:comparison?.mode??false,pending:needsLive});
  if(!needsLive||!host.open||!frame.isConnected)return;
  const value=await loadCommute(kind).catch(()=>local);
  if(value.day===local.day)send({...value,update:true});
 };
 const message=(e:MessageEvent)=>{
  if(e.source!==frame.contentWindow||e.origin!==location.origin)return;
  if(e.data==='commute-boot')void boot().catch(failure);
  if(e.data==='commute-ready'){clearTimeout(timer);loading.remove()}
  if(e.data==='return-home')close();
  if(e.data==='reload-commute'){host.addEventListener('close',()=>openTool(kind,comparison),{once:true});close();}
 };
 window.addEventListener('message',message);
 void loader.catch(failure);
 // The embedded source list also links directly to the raw weekly rates.
 frame.srcdoc=isKoretailIPhone()?scene.replace('</head>','<style>a[href^="/api/live/duty-free-exchange"]{display:none!important}</style></head>'):scene;
 host.append(loading);
 host.append(frame);document.body.append(host);host.showModal();document.documentElement.style.overflow='hidden';
 host.onclose=()=>{
  clearTimeout(timer);window.removeEventListener('message',message);
  host.remove();if(!document.querySelector('#kr-tools-v5')){document.documentElement.style.overflow=previous;if(focus instanceof HTMLElement)focus.focus({preventScroll:true});}
 };
 host.onclick=e=>{if(e.target===host)close();};
}

export function CommuteMenu(){
 const iphone=useIPhoneClient();
 const popup=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const [expanded,setExpanded]=useState(false);
 useEffect(()=>{
  const close=()=>popup.current?.close();
  window.addEventListener('resize',close);
  return ()=>window.removeEventListener('resize',close);
 },[]);
 function show(){
  const p=popup.current!,box=trigger.current!.getBoundingClientRect();
  p.showModal();p.focus({preventScroll:true});setExpanded(true);
  void import('./commute-load').catch(()=>{});
  for(const href of assets){
   if(document.head.querySelector('link[href="'+href+'"]'))continue;
   const link=document.createElement('link');link.href=href;
   link.rel=href.includes('.css')?'preload':'modulepreload';
   if(link.rel==='preload')link.as='style';
   document.head.append(link);
  }
  p.style.left=Math.max(12,Math.min(innerWidth-p.offsetWidth-12,box.left))+'px';
  p.style.top=Math.max(8,Math.min(innerHeight-p.offsetHeight-8,box.bottom+5))+'px';
 }
 return <>
  <button id="kr-launch" ref={trigger} type="button" className="kt-tools-heading kt-guide-link" aria-haspopup="dialog" aria-expanded={expanded} onClick={show}>
    <span className="pok8" aria-hidden="true"><span className="kori-head"/><svg width="24" height="12" viewBox="0 0 24 12"><path d="M2 1 Q12 3 22 1 L21 7 Q21 9 12 11 Q3 9 3 7Z" fill="#70b1ff" stroke="#286ece" strokeWidth="1.1"/><path d="M4 4 Q12 6 20 4" fill="none" stroke="#fff" strokeWidth=".9" strokeDasharray="2 1.4"/></svg></span>출근 치트키<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>
  </button>
  <dialog ref={popup} className="kr-pop kr-C" aria-label="출근 치트키" onClose={()=>setExpanded(false)} onClick={e=>{
   const r=e.currentTarget.getBoundingClientRect();
   if(e.target===e.currentTarget&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))e.currentTarget.close();
  }}>
   <div className="kr-list">{tools.map(([id,title,desc],i)=>iphone&&id==='brief'?null:<button type="button" className="kr-item" key={id} data-work={id} onClick={()=>{popup.current?.close();openTool(id);}}>
    <i aria-hidden="true" style={{backgroundImage:'url(/commute/kori'+i+'-small.webp)'}}/><span><b>{title}</b><small>{desc}</small></span><GlanceIcon name="right" size={16}/>
   </button>)}</div>
   <a className="kr-other" href={serviceGuidePath}>서비스 소개<GlanceIcon name="right" size={15}/></a>
  </dialog>
 </>;
}

export function CommuteChart({recent}:{recent:DutyFreeRecent}){
 const target=useRef<HTMLDivElement>(null),pick=useRef({index:0,mode:false});
 useEffect(()=>{
  const host=target.current!;
  let chart:{destroy:()=>void}|undefined,stopped=false;
  const script=document.createElement('script');
  script.src='/commute/chart.mjs';script.type='module';
  script.onload=()=>{
    const {koretailChart}=window as Window & {koretailChart?:(host:HTMLElement,options:object)=>{destroy:()=>void}};
    if(!koretailChart){host.textContent="환율 그래프 확인 중";return;}
    if(!stopped)chart=koretailChart(host,{days:recent.days,values:recent.days.map(d=>d.krwPerUsd),home:true,rate:true,caption:'1달러 기준',onSelect:(index:number,mode:boolean)=>{pick.current={index,mode};}});
  };
  script.onerror=()=>{if(!stopped)host.textContent='환율 그래프 확인 중';};
  document.head.append(script);
  return ()=>{stopped=true;script.remove();chart?.destroy();};
 },[recent]);
 return <div className="home6" role="group" aria-label={`${recent.start.replaceAll("-", "/")} ~ ${recent.end.replaceAll("-", "/")} KST · KRW / USD`}><div ref={target}/><button type="button" className="kr-link" onClick={()=>openTool('brief',{...pick.current,recent})}>달러 계산기 열기<GlanceIcon name="right" size={16}/></button></div>;
}
