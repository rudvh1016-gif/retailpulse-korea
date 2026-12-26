// Public vocabulary only. No labels read from input, URL, DOM or server data.
export const features = [
  'overview','briefing','rhythm','weekday','terminal','holiday',
  'now','arrivals','flights','stores','history','concourse',
  'zones','passengers','country_period','country_month',
  'prepare','news','records','more','about','wait_guide','month_guide','airport_close',
] as const;
export type Feature = typeof features[number];
export const actions = [
  'terminal_t1','terminal_t2','terminal_all','terminal_concourse',
  'date_change','language_change','ahead_1','ahead_3','ahead_6',
  'store_search','flight_list','flight_search','flight_detail','allowance_lookup',
  'country_sort','country_month_change','country_quick_find','zone_window',
  'close_seen','close_daily','close_monthly','close_t2','close_hours','close_text','close_copy',
  'flight_match','flight_empty',
  'home_default',
  'nav_home',
  'nav_compare',
  'nav_airport',
  'nav_countries',
  'nav_prepare',
  'nav_more',
  't2_option_seen',
  't2_ready',
  't2_partial',
  't2_missing',
  't2_error',
  't2_routes_seen',
  't2_airlines_seen',
  't2_text',
  't2_copy',
  'pwa_open',
] as const;
export type FeatureAction = typeof actions[number];
export type FeatureMetric = 'open' | 'time' | 'ten';
export const terminalActions = {
  all:'terminal_all',T1:'terminal_t1',T2:'terminal_t2',CONCOURSE:'terminal_concourse',
} as const;
