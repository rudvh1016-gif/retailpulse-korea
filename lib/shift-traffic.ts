import {isShiftShortcut} from './update-notice-preference';

// Classify locally. Only the closed labels below can reach the analytics module.
// A labelled link describes distribution, not the app actually used or an employee.
const sources = {
  kakao: ['kakao','social'], team: ['team','share'], qr: ['store','qr'],
  naver: ['naver','organic'], google: ['google','organic'],
  daum: ['daum','organic'], bing: ['bing','organic'],
} as const;
export type EntrySource = keyof typeof sources | 'unknown' | 'internal';
export const entryEvents = {
  kakao:'entry_kakao_link',team:'entry_team_link',qr:'entry_qr_link',
  naver:'entry_naver_search',google:'entry_google_search',daum:'entry_daum_search',
  bing:'entry_bing_search',unknown:'entry_unknown',
} as const;
function restoredDocument() {
  const navigation = typeof window === 'undefined' ? undefined
    : window.performance?.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  return navigation?.type === 'reload' || navigation?.type === 'back_forward';
}

// The briefing unmounts on tab changes. Consume only the first arrival in this
// document, without persisting an identifier or rewriting the terminal query.
let entered = false;
export function consumeAirportEntry() {
  if (entered || restoredDocument()) return false;
  entered = true;
  const {pathname,search} = window.location;
  return isShiftShortcut(pathname,search) && new URLSearchParams(search).has('from');
}

export function classifyEntry(href: string, referrer: string): EntrySource {
  try {
    const url = new URL(href);
    if (url.origin !== 'https://koretaildata.com') return 'unknown';
    if (restoredDocument()) return 'internal';
    const shortcut = isShiftShortcut(url.pathname, url.search);
    if (shortcut && url.searchParams.has('from')) return 'internal';
    const tags = url.searchParams.getAll('via');
    if (tags.length) {
      const tag = tags[0];
      return shortcut && (tag === 'kakao' || tag === 'team' || tag === 'qr') ? tag : 'unknown';
    }
    if (!referrer) return 'unknown';
    const ref = new URL(referrer);
    if (ref.origin === url.origin) return 'internal';
    if (ref.protocol !== 'https:' || ref.port || ref.username || ref.password) return 'unknown';
    switch (ref.hostname) {
      case 'www.google.com': case 'www.google.co.kr': return 'google';
      case 'search.naver.com': case 'm.search.naver.com': return 'naver';
      case 'search.daum.net': case 'm.search.daum.net': return 'daum';
      case 'www.bing.com': return 'bing';
    }
  } catch { /* Referrers can be absent or malformed. */ }
  return 'unknown';
}
export function campaignFields(source: EntrySource) {
  if (source === 'internal' || source === 'unknown') return {};
  const [campaign_source, campaign_medium] = sources[source];
  return { campaign_source, campaign_medium, campaign_name: campaign_medium === 'organic' ? 'search' : 'shift_links' };
}
export const shiftEvents = [
  'seller_visit_opt_in','seller_visit_airport','seller_visit_home','shift_airport_view','shift_airport_click',
  'shift_open','shift_date_missing','shift_from_airport','shift_setup_shown','shift_saved','shift_save_failed',
  'shift_result','shift_partial','shift_unavailable','shift_visible_3s',
  'shift_seller_opt_in','shift_seller_visible_3s','shift_copied','shift_image_created',
  'shift_share_target_chosen','shift_share_cancelled','shift_share_failed','business_hours_save_failed',
] as const;
