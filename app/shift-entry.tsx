'use client';
import {consumeAirportEntry} from '../lib/shift-traffic';
import {onShiftVisibility,shiftUncovered} from '../lib/shift-visibility';

import {useEffect, useRef, useState, type ReactNode} from 'react';
import {analyticsAvailable, trackPersonalEvent} from '../lib/personal-analytics';
import {useAnalyticsConsent} from './analytics-consent';

// Optional baseline outside the shift panel. No role persisted on the device.
export function SellerVisitChoice({origin}: {origin: 'airport' | 'home'}) {
  const {ready,briefing} = useAnalyticsConsent();
  const [sent,setSent] = useState(false);
  if (!ready || !briefing || !analyticsAvailable()) return null;
  return <details className="truth-note">
    <summary style={{cursor:'pointer',minHeight:44,display:'flex',alignItems:'center'}}>판매사원 이용 조사 (선택) ›</summary>
    {sent ? <p role="status">응답을 선택했어요.</p> : <>
      <p>아래 버튼을 누르면 판매사원이라는 응답과 이 화면의 종류를 Google Analytics에 보내 브리핑 이용률을 확인합니다. 참여하지 않아도 모든 기능을 쓸 수 있어요.</p>
      <button type="button" style={{minHeight:44,textDecoration:'underline'}} onClick={()=>{
        if (sent) return;
        setSent(true);
        trackPersonalEvent('seller_visit_opt_in',{language:'ko'});
        trackPersonalEvent(origin === 'airport' ? 'seller_visit_airport' : 'seller_visit_home',{language:'ko'});
      }}>판매사원으로 참여하기</button>
    </>}
  </details>;
}

export function ShiftOpening({lang,missing}: {lang:string;missing:boolean}) {
  const {ready,briefing}=useAnalyticsConsent();
  const opened=useRef(false), failed=useRef(false);
  useEffect(()=>{
    if (!ready || !briefing || !analyticsAvailable()) return;
    const record=()=>{
      if (!shiftUncovered()) return;
      if (!opened.current) {
        opened.current=true;
        trackPersonalEvent('shift_open',{language:lang});
        if (consumeAirportEntry()) {
          trackPersonalEvent('shift_from_airport',{language:lang});
        }
      }
      if (missing && !failed.current) {
        failed.current=true;
        trackPersonalEvent('shift_date_missing',{language:lang});
      }
    };
    record();
    return onShiftVisibility(record);
  },[ready,briefing,lang,missing]);
  return null;
}

/** A link can mount below the fold. Exposure, click and arrival are distinct. */
export function AirportShiftLink({terminal,children}:{terminal:'all'|'T1'|'T2';children:ReactNode}) {
  const link=useRef<HTMLAnchorElement>(null);
  const viewed=useRef(false);
  const {ready,briefing}=useAnalyticsConsent();
  useEffect(()=>{
    const node=link.current;
    if(!ready||!briefing||!node||viewed.current||!analyticsAvailable()||typeof IntersectionObserver==='undefined')return;
    let observer: IntersectionObserver | undefined;
    function observe(){
      observer?.disconnect();
      observer=undefined;
      if(!node||viewed.current||!shiftUncovered())return;
      const active=new IntersectionObserver(entries=>{
        const entry=entries.at(-1);
        if(active!==observer||!entry?.isIntersecting||entry.intersectionRatio<=0||!shiftUncovered()||viewed.current)return;
        viewed.current=true;
        active.disconnect();
        trackPersonalEvent('shift_airport_view',{language:'ko'});
      },{threshold:[0,0.01]});
      observer=active;
      active.observe(node);
    }
    const unsubscribe=onShiftVisibility(observe);
    observe();
    return ()=>{unsubscribe();observer?.disconnect();observer=undefined;};
  },[ready,briefing]);
  return <a ref={link} className="shift-entry-link" style={{display:'inline-flex',alignItems:'center',minHeight:48}}
    onClick={()=>trackPersonalEvent('shift_airport_click',{language:'ko'})}
    href={'/ko?insight=briefing&from=airport&terminal='+terminal}>{children}</a>;
}
