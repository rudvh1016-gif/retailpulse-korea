'use client';

import {useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {analyticsAvailable, trackPersonalEvent, type AnalyticsEventName} from '../lib/personal-analytics';
import {watchShiftNumber,onShiftVisibility,shiftUncovered} from '../lib/shift-visibility';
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
  const {ready, briefing} = useAnalyticsConsent();
  // Keep panel-level deduplication across consent changes, but forget the
  // current participation and cancel any pending timer on withdrawal.
  const sent = useRef(new Set<AnalyticsEventName>());
  const once = useCallback((event: AnalyticsEventName) => {
    if (sent.current.has(event)) return;
    sent.current.add(event);
    trackPersonalEvent(event, {language:props.lang});
  },[props.lang]);
  return ready && briefing && analyticsAvailable() ? <ActiveUsage {...props} sent={sent} once={once}/> : null;
}
function ActiveUsage({lang,configured,state,numeric,resultRef,scope,sent,once}: Props & {
  sent: RefObject<Set<AnalyticsEventName>>;
  once: (event: AnalyticsEventName) => void;
}) {
  const [seller, setSeller] = useState(false);
  const joined = useRef(false), exposed = useRef(false);
  const result = numeric && (state === 'READY' || state === 'PARTIAL');
  useEffect(() => {
    const countOpening = () => {
      if (!shiftUncovered()) return;
      if (!configured) once('shift_setup_shown');
      else {
        if (result) once('shift_result');
        if (state === 'PARTIAL') once('shift_partial');
        if (state === 'UNAVAILABLE') once('shift_unavailable');
      }
    };
    countOpening();
    return onShiftVisibility(countOpening);
  },[once,configured,state,result]);
  useLayoutEffect(() => {
    const number = resultRef.current?.querySelector('strong');
    if (!configured || !result || !number || sent.current.has('shift_visible_3s')) return;
    return watchShiftNumber(number, () => {
      exposed.current = true;
      once('shift_visible_3s');
      if (joined.current) once('shift_seller_visible_3s');
    });
  },[configured,result,state,resultRef,scope,once,sent]);
  function join() {
    if (joined.current) return;
    joined.current = true;
    setSeller(true);
    once('shift_seller_opt_in');
    if (exposed.current) once('shift_seller_visible_3s');
  }
  const [action,done,notice] = label[lang];
  return <div className="shift-data-note">
    {seller ? <span role="status">{done}</span> : <>
      <button className="shift-edit" type="button" onClick={join}>{action}</button>
      <p>{notice}</p>
    </>}
  </div>;
}
