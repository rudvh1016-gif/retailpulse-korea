import { interests, locations, roles, terminals } from './personal-choices';
import { campaignFields, classifyEntry, entryEvents, shiftEvents, type EntrySource } from './shift-traffic';
const names = [...Object.values(entryEvents),...shiftEvents,'onboarding_started','role_selected','location_selected','interests_selected','briefing_preference_selected','onboarding_completed','briefing_viewed','briefing_helpful_yes','briefing_helpful_no','briefing_used_for_work_yes','briefing_used_for_work_no','pwa_install_prompt_seen','pwa_installed',
  // Business screen (docs/REVISIT_WORKFLOW_2026-09-28.md §3). Each fires on an outcome, not
  // on a click: a view with data, a copy that succeeded, an image that was
  // made, a share target that was chosen. None carries a free value.
  'business_prep_viewed','business_prep_copied','business_prep_image_created','business_prep_share_target_chosen','business_hours_saved','business_feeling_recorded'] as const;
export type AnalyticsEventName = typeof names[number];
/** The prep verdicts, so "not enough data" can be counted without any content. */
export const PREP_STATUSES = ['ACTIONS','NO_CHANGE','PARTIAL','INSUFFICIENT','ENDED','PAST'] as const;
type EventName = AnalyticsEventName;
type Params = Record<string, unknown>;
export function validMeasurementId(value: string | undefined) { return /^G-[A-Z0-9]{4,20}$/.test(value ?? '') && !/^G-X+$/.test(value ?? '') ? value : undefined; }
export function safeAnalyticsParams(params: Params): Record<string,string> {
  const result: Record<string,string> = {};
  const enums: Record<string, readonly string[]> = {role:roles,location:locations,terminal:terminals,day:['yesterday','today','tomorrow'],language:['ko','en','zh','ja'],prep_status:PREP_STATUSES};
  for(const [key,values] of Object.entries(enums)) if(typeof params[key] === 'string' && values.includes(params[key])) result[key] = params[key];
  if(Array.isArray(params.interests)) result.interests = interests.filter(i=>(params.interests as unknown[]).includes(i)).join(',');
  return result;
}
type AnalyticsWindow = Window & {dataLayer?: unknown[]; gtag?: (...args: unknown[])=>void} & Record<string,unknown>;
// Enable only after the owner has disabled ALL Enhanced Measurement in GA4.
// Those automatic events bypass the custom event allowlist, including URL search terms.
const measurementId = process.env.NEXT_PUBLIC_GA4_ENABLED === 'true'
  ? validMeasurementId(process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID) : undefined;
// Build flags can also reach local/preview builds. Only the canonical HTTPS
// origin may load or send to the production property; no subdomains or custom ports.
function isProductionAnalyticsPage() {
  return typeof window !== 'undefined' && window.location.origin === 'https://koretaildata.com';
}
export function analyticsAvailable() {
  return Boolean(measurementId && isProductionAnalyticsPage());
}
let consent: boolean | null = null;
let initialized = false;
let allowShift = false;
const extendedEvents = new Set<string>([...Object.values(entryEvents), ...shiftEvents]);

// The additional choice never overrides an opt-out signal or internal traffic.
export function shiftSignalsAllowed() {
  if (typeof window === 'undefined' || operatorTraffic()) return false;
  const nav = window.navigator as (Navigator & {globalPrivacyControl?: boolean; msDoNotTrack?: string}) | undefined;
  const dnt = nav?.doNotTrack ?? (window as Window & {doNotTrack?: string}).doNotTrack ?? nav?.msDoNotTrack;
  return !nav?.globalPrivacyControl && dnt !== '1' && dnt !== 'yes';
}
let entry: EntrySource | null = null;
type Menu = {path:string; title:string};
let configured: Menu | null = null;
let lastPage: string | null = null;

function pageFields(menu: Menu | null) {
  return {page_location: window.location.origin + (menu?.path ?? ''), page_title: menu?.title ?? 'KORETAIL', page_referrer:''};
}
const pending: Array<{name: EventName; params: Record<string,string>}> = [];
// An operator may explicitly mark a single tab before analytics starts. No IP,
// account or free-form identifier is collected. Storage failure means unmarked.
function operatorTraffic(): boolean {
  try { return window.sessionStorage.getItem('koretail-analytics-operator-v1') === 'true'; }
  catch { return false; }
}
function init(initial: Menu | null = null) {
  if(!measurementId || !consent || !isProductionAnalyticsPage()) return false;
  const w = window as unknown as AnalyticsWindow;
  w[`ga-disable-${measurementId}`] = false;
  if(initialized) return true;
  initialized = true;
  w.dataLayer ??= [];
  w.gtag = function() {
    // Google tag consumes an Arguments object, as in its official bootstrap.
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  };
  w.gtag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
  w.gtag('js',new Date());
  // Only fixed public menu labels. Never use document.title, raw URLs or referrers.
  if (allowShift && safeAnalyticsPath(window.location.pathname ?? '')) {
    entry = classifyEntry(window.location.href, document.referrer ?? '');
  }
  configured = initial;
  w.gtag('config',measurementId,{...campaignFields(entry ?? 'unknown'),send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,...pageFields(configured),...(operatorTraffic() ? {traffic_type:'internal'} : {})});
  const script = document.createElement('script');
  script.async = true;
  script.referrerPolicy = 'no-referrer';
  script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  script.dataset.koretailAnalytics = 'true';
  document.head.append(script);
  return true;
}
// Defaults and legacy one-argument callers never grant the additional choice.
export function setAnalyticsConsent(enabled: boolean, briefing = false, pathname?: string, tab?: string | null) {
  const previous = allowShift;
  allowShift = enabled && briefing && shiftSignalsAllowed();
  if (initialized && consent === enabled && previous === allowShift) return;
  if (!allowShift) entry = null;
  if (!enabled) { lastPage = null; entry = null; }
  consent = enabled;
  if(measurementId && isProductionAnalyticsPage()) {
    const w = window as unknown as AnalyticsWindow;
    w[`ga-disable-${measurementId}`] = !enabled;
    if (enabled && initialized && previous && !allowShift) {
      w.gtag?.('set',{campaign_source:null,campaign_medium:null,campaign_name:null});
    }
    if(initialized) w.gtag?.('consent','update',{analytics_storage:enabled?'granted':'denied'});
  }
  if(enabled && analyticsAvailable() && init(analyticsMenu(pathname ?? window.location.pathname ?? '',tab))) {
    for(const event of pending.splice(0)) trackPersonalEvent(event.name,event.params);
  } else if(!enabled) pending.length = 0;
}
export function trackPersonalEvent(name: EventName, params: Params = {}) {
  if(!measurementId || !isProductionAnalyticsPage() || !names.includes(name)) return;
  // Do not queue any new event from before a choice. Shift events use only
  // a language code, even if a caller inadvertently passes other fields.
  if (extendedEvents.has(name) && (!allowShift || !shiftSignalsAllowed())) return;
  const safe = safeAnalyticsParams(extendedEvents.has(name) ? {language:params.language} : params);
  if(consent === null) { if(pending.length < 20) pending.push({name,params:safe}); return; }
  if(!consent) return;
  if(!init()) { if(pending.length < 20) pending.push({name,params:safe}); return; }
  (window as unknown as AnalyticsWindow).gtag?.('event',name,{...safe,send_to:measurementId,...pageFields(configured)});
}

// A closed route vocabulary: never copy arbitrary paths, queries, hashes or titles.
const publicPage = /^\/(?:ko|en|zh|ja)(?:\/(?:myeongdong|hongdae|seongsu|itaewon|airport-glance|airport|airport-countries|airport-prepare|forecast|where-to|consumption|business|about|more|airport-news|travel-records|tourism-desk(?:\/(?:myeongdong|hongdae|seongsu|itaewon))?))?\/?$/;
export function safeAnalyticsPath(pathname: string): string | null {
  if (pathname === '/') return '/';
  if (/^\/ko\/airport-guides\/(?:monthly-passengers|departure-wait)\/?$/.test(pathname)) return pathname.replace(/\/$/, '');
  return publicPage.test(pathname) ? pathname.replace(/\/$/, '') : null;
}
// Virtual paths are reporting keys only. Never append a raw query, hash, title
// or selected label (the briefing button can include personal work hours).
export function analyticsMenu(pathname: string, tab?: string | null): Menu | null {
  const path = safeAnalyticsPath(pathname);
  if (!path) return null;
  const [,lang,slug] = path.split('/');
  if (lang && (!slug || slug === 'airport-glance')) {
    const home = '/' + lang;
    if (tab === 'briefing') return {path:home+'/briefing',title:'내 근무 브리핑'};
    // Korean comparison criteria share a single tab. Japanese has no comparison tab.
    if (lang !== 'ja') {
      const comparison = home+'/departure-comparison';
      if (tab === 'rhythm') return {path:comparison,title:'출발편 비교'};
      if (tab === 'weekday' || tab === 'terminal' || tab === 'holiday') {
        if (lang === 'ko') return {path:comparison,title:'출발편 비교'};
        return {path:comparison+'/'+tab,title:{weekday:'평일과 주말',terminal:'터미널별',holiday:'연휴 전후'}[tab]};
      }
    }
    return {path:home,title:'공항한눈에'};
  }
  if (slug === 'airport') {
    if (tab === 'arrivals' || tab === 'flights' || tab === 'stores' || tab === 'history') {
      return {path:path+'/'+tab,title:'공항현황 · '+{arrivals:'입국',flights:'항공편',stores:'매장·시설',history:'과거'}[tab]};
    }
    return {path,title:'공항현황 · 출국'};
  }
  if (slug === 'airport-countries') {
    if (lang === 'ja') return {path,title:'국가별 출국 여객'};
    if (tab === 'passengers') return {path:path+'/passengers',title:'국가별 출국 여객'};
    if (tab === 'flights') return {path:path+'/flights',title:'국가별 항공편'};
    return {path,title:'국가별 출발 구역'};
  }
  if (slug === 'airport-prepare') return {path,title:'미리 준비'};
  if (slug === 'more') return {path,title:'더보기'};
  return {path,title:'KORETAIL'};
}

/** Called only for a rendered route, after preferences have been read. */
export function trackPageView(pathname: string, tab?: string | null) {
  if (!consent || !measurementId || !isProductionAnalyticsPage()) return;
  const menu = analyticsMenu(pathname,tab);
  if (!menu) { lastPage = null; return; }
  if (menu.path === lastPage || !init(menu)) return;
  const w = window as unknown as AnalyticsWindow;
  const page = pageFields(menu);
  if (configured?.path !== menu.path) {
    // Keep automatic events on the current screen. Only the explicit view
    // below counts as a view. Google alone measures and flushes engagement.
    w.gtag?.('config',measurementId,{update:true,send_page_view:false,...page});
    configured = menu;
  }
  lastPage = menu.path;
  w.gtag?.('event','page_view',{send_to:measurementId,...page});
  // One dispatch per full page load, never a session or unique-person count.
  const source = entry;
  entry = null;
  if (source && source !== 'internal') trackPersonalEvent(entryEvents[source]);
}
