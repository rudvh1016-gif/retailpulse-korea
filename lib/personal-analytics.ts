import {actions, features, type Feature, type FeatureMetric, type FeatureAction} from "./feature-catalog";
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
// Set by the app at document start. Safari and the installed web app retain their own choices.
export function isKoretailIPhone() {
  return typeof window !== 'undefined' && (window as Window & {__KORETAIL_IPHONE__?: boolean}).__KORETAIL_IPHONE__ === true;
}
// Build flags can also reach local/preview builds. Only the canonical HTTPS
// origin may load or send to the production property; no subdomains or custom ports.
function isProductionAnalyticsPage() {
  return typeof window !== 'undefined' && !isKoretailIPhone() && window.location.origin === 'https://koretaildata.com';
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
  if (typeof window === 'undefined' || isKoretailIPhone() || operatorTraffic()) return false;
  const nav = window.navigator as (Navigator & {globalPrivacyControl?: boolean; msDoNotTrack?: string}) | undefined;
  const dnt = nav?.doNotTrack ?? (window as Window & {doNotTrack?: string}).doNotTrack ?? nav?.msDoNotTrack;
  return !nav?.globalPrivacyControl && dnt !== '1' && dnt !== 'yes';
}
let entry: EntrySource | null = null;
let lastPage: string | null = null;
// Document-local only. A later SPA return or consent change cannot re-arm it.
let firstPage = true;
let pendingDefault = false;
const pending: Array<{name: EventName; params: Record<string,string>}> = [];
// An operator may explicitly mark a single tab before analytics starts. No IP,
// account or free-form identifier is collected. Storage failure means unmarked.
function operatorTraffic(): boolean {
  try { return window.sessionStorage.getItem('koretail-analytics-operator-v1') === 'true'; }
  catch { return false; }
}
function init() {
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
  // Never send referrer, queries, fragments, titles, user properties or automatic page views.
  if (allowShift && safeAnalyticsPath(window.location.pathname ?? '')) {
    entry = classifyEntry(window.location.href, document.referrer ?? '');
  }
  w.gtag('config',measurementId,{...campaignFields(entry ?? 'unknown'),send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:window.location.origin,page_referrer:'',page_title:'KORETAIL',...(operatorTraffic() ? {traffic_type:'internal'} : {})});
  const script = document.createElement('script');
  script.async = true;
  script.referrerPolicy = 'no-referrer';
  script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  script.dataset.koretailAnalytics = 'true';
  document.head.append(script);
  return true;
}
// Defaults and legacy one-argument callers never grant the additional choice.
export function setAnalyticsConsent(enabled: boolean, briefing = false) {
  const previous = allowShift;
  allowShift = enabled && briefing && shiftSignalsAllowed();
  if (!allowShift) entry = null;
  if (!enabled) { lastPage = null; entry = null; pendingDefault = false; firstPage = false; }
  consent = enabled;
  if(measurementId && isProductionAnalyticsPage()) {
    const w = window as unknown as AnalyticsWindow;
    w[`ga-disable-${measurementId}`] = !enabled;
    if (enabled && initialized && previous && !allowShift) {
      w.gtag?.('set',{campaign_source:null,campaign_medium:null,campaign_name:null});
    }
    if(initialized) w.gtag?.('consent','update',{analytics_storage:enabled?'granted':'denied'});
  }
  if(enabled && init()) {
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
  (window as unknown as AnalyticsWindow).gtag?.('event',name,{...safe,send_to:measurementId,page_location:window.location.origin,page_referrer:'',page_title:'KORETAIL'});
}

// A closed route vocabulary: never copy arbitrary paths, queries, hashes or titles.
const publicPage = /^\/(?:ko|en|zh|ja)(?:\/(?:myeongdong|hongdae|seongsu|itaewon|airport-glance|airport|airport-countries|airport-prepare|forecast|where-to|consumption|business|about|more|airport-news|travel-records|tourism-desk(?:\/(?:myeongdong|hongdae|seongsu|itaewon))?))?\/?$/;
export function safeAnalyticsPath(pathname: string): string | null {
  if (pathname === '/') return '/';
  if (/^\/ko\/airport-guides\/(?:departure-wait|monthly-passengers)\/?$/.test(pathname)) return pathname.replace(/\/$/, '');
  return publicPage.test(pathname) ? pathname.replace(/\/$/, '') : null;
}
/** Called only for a rendered route, after preferences have been read */
export function trackPageView(pathname: string) {
  if (!consent || !measurementId || !isProductionAnalyticsPage()) return;
  const path = safeAnalyticsPath(pathname);
  if (!path) { lastPage = null; return; }
  if (path === lastPage || !init()) return;
  lastPage = path;
  pendingDefault = firstPage && /^\/(ko|en|zh|ja)$/.test(path) &&
    !new URLSearchParams(window.location.search).has('insight');
  const opening = firstPage;
  firstPage = false;
  (window as unknown as AnalyticsWindow).gtag?.('event','page_view',{
    send_to:measurementId,page_location:window.location.origin + path,
    page_referrer:'',page_title:'KORETAIL',
  });
  if (opening && (window.matchMedia?.('(display-mode: standalone)')?.matches ||
      (window.navigator as Navigator & {standalone?:boolean})?.standalone === true)) trackAction('pwa_open');
  // One dispatch per full page load, never a session or unique-person count.
  const source = entry;
  entry = null;
  if (source && source !== 'internal') trackPersonalEvent(entryEvents[source]);
}

// No replay queue or arbitrary parameters for usage events. Only the duration
// event has a numeric value, in seconds (GA4's standard eventValue metric).
function sendUsage(name: string, seconds?: number) {
  if (!consent || !analyticsAvailable() || !shiftSignalsAllowed() ||
      !safeAnalyticsPath(window.location.pathname)) return;
  (window as unknown as AnalyticsWindow).gtag?.('event',name,{
    send_to:measurementId,page_location:window.location.origin,page_referrer:'',page_title:'KORETAIL',
    ...(seconds === undefined ? {} : {value:seconds}),
  });
}

export function trackFeature(feature: Feature, metric: FeatureMetric, seconds?: number) {
  if (!features.includes(feature) || !['open','time','ten'].includes(metric)) return;
  if (metric === 'open' && feature !== 'airport_close' && pendingDefault) {
    pendingDefault = false;
    if (feature === 'overview') trackAction('home_default');
  }
  if (feature === 'briefing' && !allowShift) return;
  if (metric === 'time' && !(typeof seconds === 'number' && seconds > 0 && seconds <= 60)) return;
  sendUsage(`kt_${metric}_${feature}`, metric === 'time' ? seconds : undefined);
}

export function trackAction(action: FeatureAction) {
  if (actions.includes(action) && action.startsWith('nav_')) pendingDefault = false;
  if (actions.includes(action)) sendUsage(`kt_use_${action}`);
}
