'use client';

import {useEffect, useRef, useState} from 'react';
import {serviceGuidePath} from '../lib/site-share';
import type {DutyFreeRecent} from '../lib/duty-free-recent';
import {GlanceIcon} from './glance-icons';
import './commute.css';

const tools = [
 ['store','우리 매장','바뀐 탑승구 확인하고 교대 메모 남기기'],
 ['brief','달러 계산기','할인한 달러 가격을 원화로 계산하기'],
 ['day','공항 첫 출근','준비물과 공항 용어 확인하기']
] as const;
type Tool = typeof tools[number][0];
type Comparison = {index:number;mode:boolean;recent:DutyFreeRecent};
const scene = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1,viewport-fit=cover">
<link rel="stylesheet" href="/commute/tools.css"><title>출근 치트키</title></head><body>
<a class="skip" href="#main">본문으로</a><header id="hdr"></header><main id="main" tabindex="-1"><p role="status">자료 확인 중…</p></main><nav id="navbar" aria-label="하단 메뉴"></nav><dialog id="dialog" aria-labelledby="sheetTitle"></dialog><div id="toasts" aria-live="polite"></div>
<template id="terminal"><img class="scenePhoto" src="/commute/kori1.webp" width="512" height="512" alt=""></template>
<template id="storeArt"><img class="scenePhoto" src="/commute/kori0.webp" width="512" height="512" alt=""></template>
<template id="badge"><img class="firstPhoto" src="/commute/kori2.webp" width="512" height="512" alt=""></template>
<script type="module" src="/commute/tools.mjs"></script></body></html>`;

function openTool(kind:Tool, comparison?:Comparison){
 const host=document.createElement('dialog'),frame=document.createElement('iframe');
 host.id='kr-tools-v5';
 frame.title=tools.find(t=>t[0]===kind)![1];
 host.setAttribute('aria-label',frame.title);
 const focus=document.activeElement,previous=document.documentElement.style.overflow;
 const close=()=>host.close();
 const message=(e:MessageEvent)=>{
  if(e.source!==frame.contentWindow||e.origin!==location.origin)return;
  if(e.data==='commute-ready')clearTimeout(timer);
  if(e.data==='return-home')close();
  if(e.data==='reload-commute'){host.addEventListener('close',()=>openTool(kind),{once:true});close();}
 };
 const data=import('./commute-load').then(mod=>mod.loadCommute(kind,comparison?.recent));
 const failure=()=>{
  if(!host.open)return;
  const button=document.createElement('button');
  button.textContent='화면을 불러오지 못했어요 · 홈으로';button.onclick=close;host.replaceChildren(button);
 };
 const timer=setTimeout(failure,22000);
 frame.onload=()=>{void data.then(value=>{
  if(!host.open)return;
  frame.contentWindow?.postMessage({...value,entry:kind,index:comparison?.index??0,mode:comparison?.mode??false},location.origin);
 }).catch(failure);};
 frame.srcdoc=scene;
 host.append(frame);document.body.append(host);host.showModal();document.documentElement.style.overflow='hidden';
 window.addEventListener('message',message);
 host.onclose=()=>{
  clearTimeout(timer);window.removeEventListener('message',message);
  host.remove();if(!document.querySelector('#kr-tools-v5')){document.documentElement.style.overflow=previous;if(focus instanceof HTMLElement)focus.focus({preventScroll:true});}
 };
 host.onclick=e=>{if(e.target===host)close();};
}

export function CommuteMenu(){
 const popup=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const [expanded,setExpanded]=useState(false);
 useEffect(()=>{
  const close=()=>popup.current?.close();
  window.addEventListener('resize',close);
  return ()=>window.removeEventListener('resize',close);
 },[]);
 function show(){
  const p=popup.current!,box=trigger.current!.getBoundingClientRect();
  p.showModal();setExpanded(true);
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
   <div className="kr-list">{tools.map(([id,title,desc],i)=><button type="button" className="kr-item" key={id} data-work={id} onClick={()=>{popup.current?.close();openTool(id);}}>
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
 return <div className="home6"><div ref={target}/><button type="button" className="kr-link" onClick={()=>openTool('brief',{...pick.current,recent})}>달러 계산기 열기<GlanceIcon name="right" size={16}/></button></div>;
}
