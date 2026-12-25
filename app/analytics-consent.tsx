"use client";
import { useSyncExternalStore } from 'react';
import { usePersonalPreferences } from './personal-preferences';
import { isKoretailIPhone, setAnalyticsConsent, shiftSignalsAllowed } from '../lib/personal-analytics';
import { browserAnalyticsDefault } from '../lib/analytics-default';
const SHIFT_KEY = 'koretail-shift-analytics-choice-v1';
let shiftFallback: boolean | null = null;
function shiftSnapshot() {
  if (shiftFallback !== null) return shiftFallback;
  try { return window.localStorage.getItem(SHIFT_KEY) === 'true'; } catch { return false; }
}
const KEY = 'koretail-analytics-consent-v1';
const CHANGE = 'koretail-analytics-consent-changed';
let fallback: string | null = null;
let storageFailed = false;
function snapshot() {
  if (storageFailed) return fallback;
  try { return window.localStorage.getItem(KEY); } catch { return fallback; }
}
function subscribe(callback: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === SHIFT_KEY || event.key === null) { shiftFallback = null; callback(); }
    if (event.key === KEY || event.key === null) { storageFailed = false; fallback = null; callback(); }
  };
  window.addEventListener(CHANGE, callback);
  window.addEventListener('storage', storage);
  return () => { window.removeEventListener(CHANGE, callback); window.removeEventListener('storage', storage); };
}
/**
 * On by default since 2026-10-14 (owner decision, docs/approvals/ga4-default-on-20261014.json):
 * a choice made on 더보기 wins, then the older personal-briefing answer, then this browser's
 * default (lib/analytics-default.ts: off in EU/EEA/UK/Swiss time zones and under GPC or DNT).
 */
export function useAnalyticsConsent() {
  const { ready, preferences } = usePersonalPreferences();
  const raw = useSyncExternalStore(subscribe, snapshot, () => undefined);
  const fallback = typeof preferences?.analytics === 'boolean' ? preferences.analytics : browserAnalyticsDefault();
  const optedIn = useSyncExternalStore(subscribe, shiftSnapshot, () => false);
  // The server and the initial hydration pass have no device marker.
  if (raw !== undefined && isKoretailIPhone()) {
    return { iphone: true, briefing: false, permitted: false, ready, enabled: false, storageFailed: false };
  }
  const permitted = raw !== undefined && shiftSignalsAllowed();
  const briefing = permitted && raw === 'true' && optedIn;
  return { briefing, permitted, ready: ready && raw !== undefined, enabled: raw === 'true' || (raw === null && fallback), storageFailed };
}
function save(enabled: boolean, briefing = false) {
  // Remove the extended permission before changing the basic preference.
  shiftFallback = false;
  let shiftFailed = false;
  try {
    if (briefing && enabled) window.localStorage.setItem(SHIFT_KEY, 'true');
    else window.localStorage.removeItem(SHIFT_KEY);
    shiftFallback = null;
  } catch { shiftFailed = true; }
  fallback = String(enabled);
  try { window.localStorage.setItem(KEY, fallback); storageFailed = false; } catch { storageFailed = true; }
  if (shiftFailed) storageFailed = true;
  if (storageFailed) {
    shiftFallback = false;
    try { window.localStorage.removeItem(SHIFT_KEY); } catch { /* denied */ }
  }
  setAnalyticsConsent(enabled, !storageFailed && briefing);
  window.dispatchEvent(new Event(CHANGE));
}
const copy = {
  ko: ['선택적 이용 통계', 'Google Analytics로 방문 수와 페이지·기능 이용 기록을 집계합니다.', '기기 저장이 차단되어 이번 탭에서만 적용됩니다'],
  en: ['Optional usage analytics', 'Google Analytics records visits, page views and feature use including time on screen to improve the service It is on by default; in Europe it starts only when you turn it on No search terms, personal input or advertising tracking You can turn this off at any time', 'Storage is blocked This choice applies only in this tab'],
  zh: ['可选使用统计', 'Google Analytics 记录访问、页面浏览和功能使用（包括显示时长）以改进服务 默认开启，欧洲需手动开启 不包含搜索词、个人输入或广告跟踪 可随时关闭', '存储被阻止 此选择仅适用于当前标签页'],
  ja: ['任意の利用統計', 'Google Analytics で訪問・ページ閲覧と機能の利用や表示時間を記録しサービス改善に使用します 初期設定はオンで、欧州では自分でオンにした場合のみ記録します 検索語・個人入力・広告追跡は含まずいつでも無効にできます', '保存がブロックされています このタブのみ有効です'],
} as const;
const iphoneCopy = {
  ko: ['iPhone 앱의 이용 통계', '이 앱은 Google Analytics로 이용 통계를 보내지 않습니다.', '개인정보 처리방침', '도움말 및 문의', '온라인 연결 설정'],
  en: ['iPhone app analytics', 'This app does not send usage data to Google Analytics.', 'Privacy policy (Korean)', 'Help and contact (Korean)', 'Online connection settings'],
  zh: ['iPhone 应用使用统计', '此应用不会向 Google Analytics 发送使用数据。', '隐私政策（韩语）', '帮助与联系（韩语）', '在线连接设置'],
  ja: ['iPhone アプリの利用統計', 'このアプリは Google Analytics に利用データを送信しません。', 'プライバシーポリシー（韓国語）', 'ヘルプとお問い合わせ（韓国語）', 'オンライン接続設定'],
} as const;
export default function AnalyticsConsent({ lang }: { lang: keyof typeof copy }) {
  const { iphone, ready, enabled, briefing, permitted, storageFailed: failed } = useAnalyticsConsent();
  if (iphone) {
    const [title, description, privacy, support, connection] = iphoneCopy[lang];
    return <section className="preference-block" aria-labelledby="analytics-consent-title">
      <strong id="analytics-consent-title">{title}</strong>
      <p className="truth-note">{description}</p>
      <p><a href="/iphone-connection" target="_blank" rel="noopener noreferrer">{connection}</a></p>
      <p><a href="/privacy/iphone" hrefLang="ko" target="_blank" rel="noopener noreferrer">{privacy}</a> · <a href="/support" hrefLang="ko" target="_blank" rel="noopener noreferrer">{support}</a></p>
    </section>;
  }
  const text = copy[lang];
  return <section className="preference-block" aria-labelledby="analytics-consent-title">
    <label id="analytics-consent-title"><input name="usage-analytics" aria-describedby="analytics-consent-description" type="checkbox" checked={enabled} disabled={!ready} onChange={event => save(event.target.checked)} /> {text[0]}</label>
    <p id="analytics-consent-description" className="truth-note">{text[1]}</p>
    {lang==='ko'&&<details className="analytics-scope">
      <summary>수집 범위와 설정 방법</summary>
      <p>이용 통계는 서비스 개선에만 사용합니다. 화면별 열기와 표시 시간, 터미널 변경·검색 시작 등 조작 횟수를 집계합니다. 검색어와 개인 입력 내용은 수집하지 않으며 광고 추적은 하지 않습니다.</p>
      <p>기본 설정은 사용입니다. 유럽에서는 동의 후에만 집계합니다. 언제든지 위 항목을 해제할 수 있습니다.</p>
    </details>}
    {lang==='ko'&&<div>
      <label className="truth-note" style={{minHeight:48}}>
        <input style={{width:21,height:21,flex:'none',margin:0}} type="checkbox" name="briefing-analytics" checked={briefing} disabled={!ready||!enabled||!permitted}
          aria-describedby="briefing-analytics-description" onChange={e=>save(true,e.target.checked)}/>
        유입 경로와 근무 브리핑 통계에 참여하기 (선택)
      </label>
      <p id="briefing-analytics-description">직접 선택하면 Google Analytics에 링크 종류와 검색 출처, 브리핑 열기·표시 시간·결과 노출·저장·공유 동작을 보냅니다. 근무시간과 검색어, 공유 내용은 보내지 않습니다. 판매사원 응답은 따로 선택합니다. 참여하지 않아도 모든 기능을 쓸 수 있습니다.</p>
      {ready&&!permitted&&<p>현재 브라우저의 추적 거부 또는 내부 방문 설정으로 추가 통계를 보내지 않습니다.</p>}
    </div>}
    {failed && <p role="status" className="truth-note">{text[2]}{lang==='ko'?'. 추가 통계는 전송하지 않습니다.':''}</p>}
    {lang === 'ko' && <p><a href="/privacy" target="_blank" rel="noopener noreferrer" aria-label="개인정보 처리 안내 (새 창)">개인정보 처리 안내 ↗</a> · <a href="/support" target="_blank" rel="noopener noreferrer" aria-label="도움말 및 문의 (새 창)">도움말 및 문의 ↗</a></p>}
  </section>;
}
