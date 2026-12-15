"use client";
import { useSyncExternalStore } from 'react';
import { usePersonalPreferences } from './personal-preferences';
import { setAnalyticsConsent } from '../lib/personal-analytics';
import { browserAnalyticsDefault } from '../lib/analytics-default';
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
  return { ready: ready && raw !== undefined, enabled: raw === 'true' || (raw === null && fallback), storageFailed };
}
function save(enabled: boolean) {
  fallback = String(enabled);
  try { window.localStorage.setItem(KEY, fallback); storageFailed = false; } catch { storageFailed = true; }
  setAnalyticsConsent(enabled);
  window.dispatchEvent(new Event(CHANGE));
}
const copy = {
  ko: ['선택적 이용 통계', 'Google Analytics로 방문 수와 페이지·기능 이용 기록을 집계합니다.', '기기 저장이 차단되어 이번 탭에서만 적용됩니다'],
  en: ['Optional usage analytics', 'Google Analytics records visits, page views and feature use to improve the service It is on by default; in Europe it starts only when you turn it on No search terms, personal input or advertising tracking You can turn this off at any time', 'Storage is blocked This choice applies only in this tab'],
  zh: ['可选使用统计', 'Google Analytics 记录访问、页面浏览和功能使用以改进服务 默认开启，欧洲需手动开启 不包含搜索词、个人输入或广告跟踪 可随时关闭', '存储被阻止 此选择仅适用于当前标签页'],
  ja: ['任意の利用統計', 'Google Analytics で訪問・ページ閲覧と機能の利用を記録しサービス改善に使用します 初期設定はオンで、欧州では自分でオンにした場合のみ記録します 検索語・個人入力・広告追跡は含まずいつでも無効にできます', '保存がブロックされています このタブのみ有効です'],
} as const;
export default function AnalyticsConsent({ lang }: { lang: keyof typeof copy }) {
  const { ready, enabled, storageFailed: failed } = useAnalyticsConsent();
  const text = copy[lang];
  return <section className="preference-block" aria-labelledby="analytics-consent-title">
    <label id="analytics-consent-title"><input name="usage-analytics" aria-describedby="analytics-consent-description" type="checkbox" checked={enabled} disabled={!ready} onChange={event => save(event.target.checked)} /> {text[0]}</label>
    <p id="analytics-consent-description" className="truth-note">{text[1]}</p>
    {lang==='ko'&&<details className="analytics-scope">
      <summary>수집 범위와 설정 방법</summary>
      <p>이용 통계는 서비스 개선에만 사용합니다. 검색어와 개인 입력 내용은 수집하지 않으며 광고 추적은 하지 않습니다.</p>
      <p>기본 설정은 사용입니다. 유럽에서는 동의 후에만 집계합니다. 언제든지 위 항목을 해제할 수 있습니다.</p>
    </details>}
    {failed && <p role="status" className="truth-note">{text[2]}</p>}
    {lang === 'ko' && <p><a href="/privacy" target="_blank" rel="noopener noreferrer" aria-label="개인정보 처리 안내 (새 창)">개인정보 처리 안내 ↗</a> · <a href="/support" target="_blank" rel="noopener noreferrer" aria-label="도움말 및 문의 (새 창)">도움말 및 문의 ↗</a></p>}
  </section>;
}
