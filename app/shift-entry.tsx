'use client';

import {useEffect, useRef, useState} from 'react';
import {analyticsAvailable, trackPersonalEvent} from '../lib/personal-analytics';
import {useAnalyticsConsent} from './analytics-consent';

// Optional baseline outside the shift panel. No role persisted on the device.
export function SellerVisitChoice({origin}: {origin: 'airport' | 'home'}) {
  const {ready,enabled} = useAnalyticsConsent();
  const [sent,setSent] = useState(false);
  if (!ready || !enabled || !analyticsAvailable()) return null;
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
  const {ready,enabled}=useAnalyticsConsent();
  const opened=useRef(false), failed=useRef(false);
  useEffect(()=>{
    if (!ready || !enabled || !analyticsAvailable()) return;
    const record=()=>{
      if (document.visibilityState !== 'visible') return;
      if (!opened.current) {
        opened.current=true;
        trackPersonalEvent('shift_open',{language:lang});
        if (new URLSearchParams(window.location.search).get('from') === 'airport') {
          trackPersonalEvent('shift_from_airport',{language:lang});
        }
      }
      if (missing && !failed.current) {
        failed.current=true;
        trackPersonalEvent('shift_date_missing',{language:lang});
      }
    };
    record();
    document.addEventListener('visibilitychange',record);
    return ()=>document.removeEventListener('visibilitychange',record);
  },[ready,enabled,lang,missing]);
  return null;
}
