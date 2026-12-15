'use client';

import {useEffect, useRef, useState, type RefObject} from 'react';
import {analyticsAvailable, trackPersonalEvent} from '../lib/personal-analytics';
import {watchShiftNumber} from '../lib/shift-visibility';
import type {ShiftAvailability} from '../lib/shift-briefing';
import type {Lang} from './retailpulse-data';
import {useAnalyticsConsent} from './analytics-consent';

type Props = {
  lang: Lang;
  configured: boolean;
  state: ShiftAvailability;
  numeric: boolean;
  resultRef: RefObject<HTMLParagraphElement | null>;
  scope: string;
};
const label = {
  ko: ['판매사원으로 이번 브리핑 이용 통계에 참여하기 (선택)', '판매사원으로 참여했어요', '선택하면 이번 화면의 판매사원 응답과 결과 노출 여부를 Google Analytics에 보냅니다.'],
  en: ['Join this briefing’s statistics as sales staff (optional)', 'Participating as sales staff', 'If selected, your sales staff response and result visibility are sent to Google Analytics for this screen.'],
  ja: ['販売員として今回の利用統計に参加する（任意）', '販売員として参加しました', '選択すると、この画面での販売員の回答と結果の表示状況が Google Analytics に送信されます。'],
  zh: ['以销售人员身份参与本次简报统计（可选）','已作为销售人员参与', '选择后，本页的销售人员回答及结果显示情况将发送至 Google Analytics。'],
} as const;

export function ShiftUsage(props: Props) {
  const {ready, enabled} = useAnalyticsConsent();
  return ready && enabled && analyticsAvailable() ? <ActiveUsage {...props}/> : null;
}
function ActiveUsage({lang,configured,state,numeric,resultRef,scope}: Props) {
  const sent = useRef(new Set<string>());
  const [seller, setSeller] = useState(false);
  const result = numeric && (state === 'READY' || state === 'PARTIAL');
  useEffect(() => {
    const once = (event: Parameters<typeof trackPersonalEvent>[0]) => {
      if (sent.current.has(event)) return;
      sent.current.add(event);
      trackPersonalEvent(event, {language:lang});
    };
    const countOpening = () => {
      if (document.visibilityState !== 'visible') return;
      once('shift_open');
      if (new URLSearchParams(window.location.search).get('from') === 'airport') once('shift_from_airport');
      if (!configured) once('shift_setup_shown');
      else {
        if (result) once('shift_result');
        if (state === 'PARTIAL') once('shift_partial');
        if (state === 'UNAVAILABLE') once('shift_unavailable');
      }
    };
    countOpening();
    document.addEventListener('visibilitychange',countOpening);
    return () => document.removeEventListener('visibilitychange',countOpening);
  },[lang,configured,state,result]);
  useEffect(() => {
    if (!configured || !result || !resultRef.current || sent.current.has('shift_visible_3s')) return;
    return watchShiftNumber(resultRef.current, () => {
      sent.current.add('shift_visible_3s');
      trackPersonalEvent('shift_visible_3s',{language:lang});
      if (sent.current.has('shift_seller_opt_in')) trackPersonalEvent('shift_seller_visible_3s',{language:lang});
    });
  },[configured,result,state,resultRef,scope,lang]);
  function join() {
    if (sent.current.has('shift_seller_opt_in')) return;
    sent.current.add('shift_seller_opt_in');
    setSeller(true);
    trackPersonalEvent('shift_seller_opt_in',{language:lang});
    if (sent.current.has('shift_visible_3s')) trackPersonalEvent('shift_seller_visible_3s',{language:lang});
  }
  const [action,done,notice] = label[lang];
  return <div className="shift-data-note">
    {seller ? <span role="status">{done}</span> : <>
      <button className="shift-edit" type="button" onClick={join}>{action}</button>
      <p>{notice}</p>
    </>}
  </div>;
}
