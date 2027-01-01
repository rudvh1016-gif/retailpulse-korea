import { formatChangeRate, formatCountChange } from './change-rate';
import { kstDayOf, kstNowIsoOf, shiftKstDay } from './kst';
import { dailyZones, tracking, closesMonth, type Zones, type MonthReview } from './close-zones';


export const scopes = ['all', 'T1', 'T2'] as const;
export type CloseScope = (typeof scopes)[number];
export type Building = Exclude<CloseScope, 'all'>;
type Count = number | null;
export type Flights = { total: number; routeCount?:number; countries: Record<string, number> | null; east: Count; west: Count; zones?: Zones; unverifiedGates?: number };
export type Pair<T> = Record<Building, T | null>;
export type CloseDay = {
  day: string;
  flights: Pair<Flights> | null;
  assigned?: {flights:Pair<Flights>; excluded:number};
  issue?: 'missing'|'incomplete'|'invalid';
  retrievedAt?: string;
};
export type Brief = { day: string; waiting: boolean; days: CloseDay[] };
export type Forecast = { day: string; days: Pair<number[]>[]; month?:MonthReview; baseline?:string };
export const countries = {
  US: '미국',
  CN: '중국',
  JP: '일본',
  VN: '베트남',
  TW: '대만',
  TH: '태국',
  HK: '홍콩',
  SG: '싱가포르',
  AU: '호주',
  CA: '캐나다',
  PH: '필리핀',
  MY: '말레이시아',
};
export const bands = [0, 6, 9, 11, 16, 21, 24];
export const count = (n: number) => n.toLocaleString('ko-KR');
export const shortDate = (day: string) => Number(day.slice(5, 7)) + '/' + Number(day.slice(-2));
export const longDate = (day: string) =>
  Number(day.slice(5, 7)) +
  '월 ' +
  Number(day.slice(-2)) +
  '일(' +
  '일월화수목금토'[new Date(day + 'T00:00:00Z').getUTCDay()] +
  ')';
// Use the same non-cancelled physical flights as the destination list.
// T1 total includes the concourse, while gate comparisons cover the main building.
export type CurrentScan=import('./glance-week-comparison').GlanceWeekReference['selectedCardSnapshot'];
export function scheduledDay(day:string,rows:readonly import('./airport-departure-map').MapFlight[],retrievedAt?:string|null,scan?:CurrentScan):CloseDay|null {
  if(!rows.length||!retrievedAt||!Number.isFinite(Date.parse(retrievedAt))||kstDayOf(retrievedAt)!==day)return null;
  function area():Flights{return {total:0,east:0,west:0,countries:{},zones:{routes:{}}}}
  const flights={T1:area(),T2:area()};
  let excluded=0;
  for(const row of rows){
    if(!Number.isFinite(Date.parse(row.scheduledAt))||kstDayOf(row.scheduledAt)!==day)return null;
    if(row.building==='UNKNOWN'){excluded++;continue}
    const f=row.building==='T2'?flights.T2:flights.T1;
    f.total++;
    const code=row.destination?.country;
    if(!code)f.countries=null;
    else if(f.countries)f.countries[code]=(f.countries[code]??0)+1;
    if(row.building==='CONCOURSE')continue;
    if(row.side==='UNVERIFIED'){f.unverifiedGates=(f.unverifiedGates??0)+1;continue}
    if(row.side!=='WEST')f.east!++;
    if(row.side!=='EAST')f.west!++;
    if(!code){delete f.zones;continue}
    if(f.zones){
      const counts=f.zones.routes[code]??=[0,0,0];
      counts[row.side==='EAST'?0:row.side==='WEST'?1:2]++;
    }
  }
  if(!flights.T1.total||!flights.T2.total)return null;
  for(const f of Object.values(flights))if(f.zones&&!Object.keys(f.zones.routes).length)delete f.zones;
  // A newer full manifest can drop rows still present in the stored route list.
  if(!excluded && scan?.provisional && scan.day===day && scan.retrievedAt===retrievedAt){
    const {T1,T2,CONCOURSE,all}=scan.totals;
    if([T1,T2,CONCOURSE,all].every(n=>Number.isSafeInteger(n)&&n>0)&&T1+T2+CONCOURSE===all){
      for(const key of ['T1','T2'] as const){
        const scheduled=key==='T1'?T1+CONCOURSE:T2;
        if(scheduled!==flights[key].total){
          flights[key].routeCount=flights[key].total;
          flights[key].total=scheduled;
        }
      }
    }
  }
  return excluded?{day,retrievedAt,flights:null,assigned:{flights,excluded}}:{day,retrievedAt,flights};
}

export const comparisonDates=(day:string)=>[day,shiftKstDay(day,-1),shiftKstDay(day,-7)];
export function comparisonClock(iso:string){
  const day=kstDayOf(iso);
  return {...closeClock(iso),day,keys:comparisonDates(day)};
}

export function closeClock(iso: string) {
  const today = kstDayOf(iso),
    day = shiftKstDay(today, -1);
  const waiting = Number(kstNowIsoOf(iso).slice(11, 13)) < 3;
  const next = Date.parse((waiting ? today : shiftKstDay(today, 1)) + (waiting ? 'T03' : 'T00') + ':00:00+09:00');
  return { day, waiting, next, keys: comparisonDates(day) };
}
// Assigned-only reports are stable when both terminal matrices are verified.
// The legacy whole-airport total still stays null if a terminal is unknown.
export function gateExclusion(days: CloseDay[], scope: CloseScope) {
  return days.slice(0, 2).flatMap(d => {
    const pair = d.flights ?? d.assigned?.flights;
    const n = (['T1','T2'] as const).reduce((sum,key) =>
      sum + (scope === 'all' || scope === key ? pair?.[key]?.unverifiedGates ?? 0 : 0), 0);
    return n ? [shortDate(d.day) + ' 탑승구 미확인\u00a0' + n + '편'] : [];
  }).join(' · ');
}
export function settledCloseDay(day:CloseDay){
  const pair=day.flights??day.assigned?.flights;
  return (['T1','T2'] as const).every(key=>{
    const row=pair?.[key];
    return !!row?.zones && row.east!=null && row.west!=null && (!day.flights || !!row.countries);
  });
}
export type Line = { label: string; now: Count; prior: Count; week: Count };
export function change(now: Count, base: Count) {
  const value = now === null || base === null ? null : now - base;
  const tone = value === null ? 'missing' : value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  const verb = value === null ? '집계 중' : value > 0 ? '증가' : value < 0 ? '감소' : '변동 없음';
  const signed = value === null ? '집계 중' : formatCountChange(value, count, true);
  // Counts are always comparable for measured zeroes. Avoid a misleading rate on a tiny base.
  const rate = value !== null && base !== null && base >= 5 ? (value * 100) / base : null;
  const pct = rate === null ? null : rate !== 0 && Math.abs(rate) < 0.5
    ? (rate > 0 ? '+<1%' : '△ <1%') : formatChangeRate(rate);
  return { value, tone, verb, signed, pct };
}
function line<T>(label: string, days: (Pair<T> | null)[], scope: CloseScope, read: (value: T) => Count): Line {
  const [now = null, prior = null, week = null] = days.map((pair) => {
    const get = (key: Building) => (pair?.[key] == null ? null : read(pair[key]));
    if (scope !== 'all') return get(scope);
    const a = get('T1'),
      b = get('T2');
    return a === null || b === null ? null : a + b;
  });
  return { label, now, prior, week };
}
export function flightLines(brief: Brief, scope: CloseScope) {
  const series = brief.days.map((d) => d.flights);
  const total = (key: CloseScope) => line(key === 'all' ? '전체' : key, series, key, (v) => v.total);
  const routes = Object.entries(countries).map(([id, name]) =>
    line(name, series, scope, (v) => v.countries?.[id] ?? null),
  );
  const sorted = routes.filter((x) => x.now || x.prior || x.week).sort((a, b) => (b.now ?? 0) - (a.now ?? 0));
  const moves = sorted
    .filter((x) => x.now !== null && x.prior !== null && x.now !== x.prior)
    .sort((a, b) => Math.abs(b.now! - b.prior!) - Math.abs(a.now! - a.prior!));
  const plus = moves.find((x) => x.now! > x.prior!),
    minus = moves.find((x) => x.now! < x.prior!);
  const main = [...new Set([...sorted.slice(0, 3), routes[0], plus, minus])].filter(
    (x): x is Line => !!x && sorted.includes(x),
  );
  const gates = (key: Building) => [
    line('동편과 중앙', series, key, (v) => v.east),
    line('서편과 중앙', series, key, (v) => v.west),
  ];
  const keys: Building[] = scope === 'all' ? ['T1', 'T2'] : [scope];
  const areas = keys.map((key) => ({ key, rows: gates(key) }));
  const totals = keys.map(total);
  const result = total(scope);
  const complete = [...totals, ...routes, ...areas.flatMap((x) => x.rows)].every(
    (x) => x.now !== null && x.prior !== null && x.week !== null,
  );
  return { result, totals, routes: main, areas, plus, minus, complete };
}
// The home notice compares the whole day. Never sum the two overlapping gate zones.
export function closeHeadline({ result, totals, areas }: ReturnType<typeof flightLines>) {
  const movement = (row: Line) => {
    const { value, tone, verb } = change(row.now, row.prior);
    if (value === null) return null;
    return { text: value === 0 ? verb : count(Math.abs(value)) + '편 ' + verb, tone };
  };
  const title = movement(result);
  const rows = totals.length === 2 ? totals : areas[0].rows;
  const details = rows.flatMap((row) => {
    const detail = movement(row);
    return detail ? [{ label: row.label, ...detail }] : [];
  });
  return { title, details: title && details.length === 2 ? details : [] };
}

export function forecastLines(forecast: Forecast, scope: CloseScope) {
  const series = forecast.days;
  const hour = (v: number) => String(v).padStart(2, '0');
  return [
    line('하루 합계', series, scope, (v) => v.reduce((a, b) => a + b, 0)),
    ...bands
      .slice(1)
      .map((end, i) => line(hour(bands[i]) + '–' + hour(end) + '시', series, scope, (v) => v[i] ?? null)),
  ];
}
export type CloseArtwork = 'routes' | 'gates' | 'passengers';
export type Phrase = { text: string; tone?: ReturnType<typeof change>['tone']; art?: CloseArtwork; amount?: string };
type Sentence = Phrase[];
const plain = (text: string, art?: CloseArtwork): Phrase => (art ? { text, art } : { text });
function comparison(row: Line, base: 'prior' | 'week', unit = '편', rate = true, ending: 'finish' | 'connect' | 'amount' = 'finish'): Phrase {
  const { value, tone, pct } = change(row.now, row[base]);
  const connect = ending === 'connect';
  if (value === null) return { text: connect ? '집계 중이고' : '집계 중입니다.', tone };
  if (!value) return { text: connect ? '같았고' : '같았습니다.', tone };
  const verb = value > 0 ? (connect ? '늘었고' : '늘었습니다.') : (connect ? '줄었고' : '줄었습니다.');
  // A nonzero change can round to zero when the terminal has hundreds of flights.
  const percent = pct?.includes('<1%') ? '1% 미만' : pct;
  return { text: count(Math.abs(value)) + unit + (rate && percent ? '(' + percent + ')' : '') + (ending === 'amount' ? '' : ' ' + verb), tone };
}

function compareBoth(row: Line, unit = '편'): Sentence {
  if (row.week === row.prior && row.week !== null) {
    if (row.now === row.week) return [plain('전날과 지난주 같은 요일에도 같은 수치를 기록했습니다.')];
    return [plain('전날과 지난주 같은 요일보다 각각 '),
      comparison(row, 'week', unit)];
  }
  const sameDirection = change(row.now, row.week).tone === change(row.now, row.prior).tone;
  return [
    plain(row.now === row.week ? '지난주 같은 요일과 ' : '지난주 같은 요일보다 '),
    comparison(row, 'week', unit, true, sameDirection ? 'amount' : 'connect'),
    plain(row.now === row.prior ? ', 전날과 ' : ', 전날보다 '),
    comparison(row, 'prior', unit),
  ];
}

function gateChanges(east: Line, west: Line, base: 'prior' | 'week'): Sentence {
  const day = base === 'prior' ? '전날' : '지난주 같은 요일';
  const sameEast = east.now === east[base];
  const sameWest = west.now === west[base];
  const sameDirection = change(east.now, east[base]).tone === change(west.now, west[base]).tone;
  if (sameEast && sameWest) return [plain('동편과 서편 모두 ' + day + '과 같았습니다.')];
  return [
    plain(base === 'prior' ? (sameEast ? '전날과 비교하면 동편은 ' : '전날보다 동편은 ') : '지난주 같은 요일과 비교하면 동편은 '),
    sameEast ? plain('변동이 없었고') : comparison(east, base, '편', base === 'prior', sameDirection ? 'amount' : 'connect'),
    plain(', 서편은 '),
    sameWest ? plain('변동이 없었습니다.') : comparison(west, base, '편', base === 'prior'),
  ];
}

// This window applies to the closed day, independently of the short check-in notice.

function gateReport(
  day: string,
  scope: CloseScope,
  { key, rows: [east, west] }: ReturnType<typeof flightLines>['areas'][number],
  first: boolean,
): Sentence {
  const track = key === 'T2' && tracking(day);
  const prefix = track ? '대한항공과 아시아나항공 통합 후 T2 ' : scope === 'all' ? key + ' ' : '';
  const gate: Sentence = [plain(prefix + '탑승구 배정\n', first ? 'gates' : undefined)];
  const a = change(east.now, east.prior);
  const b = change(west.now, west.prior);
  // The two zones share the centre. Compare their signed changes; never add the counts.
  const together = a.tone === b.tone && (a.tone === 'up' || a.tone === 'down');
  gate.push(...gateChanges(east, west, 'prior'));
  if (together && (track || (key === 'T1' && a.tone === 'up')) && a.value !== b.value) {
    const eastChange = Math.abs(a.value!);
    const westChange = Math.abs(b.value!);
    gate.push(
      plain(eastChange > westChange ? '\n동편이 서편보다 ' : '\n서편이 동편보다 '),
      { text: count(Math.abs(eastChange - westChange)) + '편 더 ' + (a.tone === 'up' ? '늘었습니다.' : '줄었습니다.'), tone: a.tone },
    );
  }
  const samePattern = a.tone !== b.tone && a.value && b.value
    && a.tone === change(east.now, east.week).tone && b.tone === change(west.now, west.week).tone;
  if (samePattern) {
    gate.push(plain('\n지난주 같은 요일보다도 동편은 '), comparison(east, 'week', '편', false, 'connect'),
      plain(', 서편은 '), comparison(west, 'week', '편', false));
  } else {
    gate.push(plain('\n'), ...gateChanges(east, west, 'week'));
  }
  return gate;
}

export function reportFor(brief: Brief, scope: CloseScope, forecast?: Forecast | null): Sentence[] {
  const { result, totals, areas, routes, plus, minus, complete } = flightLines(brief, scope);
  if (!complete || !result.now) return [];
  const place = scope === 'all' ? '인천공항 전체' : '인천공항 ' + scope;
  const text: Sentence[] = [
    [plain(longDate(brief.day) + ' ' + place + ' 출발편 동향 보고')],
    [{ text: '하루 출발편은 총 ' + count(result.now) + '편이었습니다.\n', art: 'routes', amount: count(result.now) + '편' }, ...compareBoth(result)],
  ];
  if (scope === 'all')
    text.push(
      totals.flatMap((r, i) => [
        plain((i ? '\n' : '') + r.label + (r.label === 'T1' ? '은 ' : '는 ') + count(r.now!) + '편으로, ' + (r.now === r.prior ? '전날과 ' : '전날보다 ')),
        comparison(r, 'prior', '편', false),
      ]),
    );
  const us = routes.find((x) => x.label === '미국');
  const routeSummary: Sentence = [];
  for (const route of new Set([plus, minus, us])) {
    if (!route) continue;
    const name = route.label + '행은 ';
    const total = count(route.now!) + '편';
    if (!routeSummary.length) routeSummary.push(plain('목적지별로 보면 '));
    else routeSummary.push(plain(route === minus && plus ? '\n반면 ' : '\n'));
    if (route.now === route.prior) {
      if (route.now === route.week) routeSummary.push(plain(name + '전날과 지난주 같은 요일 모두 ' + total + '으로 같았습니다.'));
      else routeSummary.push(plain(name + '전날과 같은 ' + total + '으로, 지난주 같은 요일보다 '), comparison(route, 'week'));
    } else {
      routeSummary.push(plain(name + total + '으로, '), ...compareBoth(route));
    }
  }
  if (routeSummary.length) text.push(routeSummary);
  areas.forEach((area, index) => {
    text.push(gateReport(brief.day, scope, area, index === 0));
    for(const line of zoneNotes(brief,area.key,forecast))text.push([plain(line)]);
  });
  for(const line of monthNotes(brief.day,scope,forecast))text.push([plain(line)]);
  if (forecast?.day === brief.day) {
    const pax = forecastLines(forecast, scope)[0];
    if (pax.now !== null && pax.prior !== null && pax.week !== null)
      text.push([
        { text: '환승객을 제외한 출국 예상 여객은 ' + count(pax.now) + '명이었습니다.\n', art: 'passengers', amount: count(pax.now) + '명' },
        ...compareBoth(pax, '명'),
      ]);
  }
  text.push([
    plain(
      '출발 예정 시각을 기준으로 결항편은 제외하고 공동운항편은 한 편으로 집계했습니다.\n' +
        (scope === 'T2' ? '' : 'T1 출발편에는 탑승동을 포함했고, 탑승구는 본관만 비교했습니다.\n') +
        '동편과 서편 수치에는 중앙 탑승구가 각각 포함돼 있어 두 수치를 더하면 중복됩니다.',
    ),
  ]);
  return text;
}

export function zoneNotes(brief:Brief,key:Building,forecast?:Forecast|null){
 const [now,prior,week]=brief.days.map(d=>d.flights?.[key]?.zones);
 const track=key==='T2'&&tracking(brief.day);
 const notes=dailyZones(now,prior,week,track);
 if(track){
  if(forecast?.day===brief.day&&forecast.baseline)notes.push(forecast.baseline);
  else notes.push('통합 전 4주 같은 요일 평균 확인 중');
  notes.push('통합 전 KE·OZ 합계와 통합 후 KE 운항편 기준입니다. 편명 변경만으로 증편으로 보지 않으며 다른 요인도 영향을 줄 수 있습니다.');
 }
 return notes;
}
export function monthNotes(day:string,scope:CloseScope,forecast?:Forecast|null){
 if(!closesMonth(day))return [];
 const review=forecast?.day===day?forecast.month:undefined;
 const start=day.slice(0,4)+'년 '+Number(day.slice(5,7))+'월 마감';
 if(!review)return [start+' · 전달 비교 확인 중'];
 const result=[start+' · '+review.previous+' 대비\n마감 '+review.days+'일 · 비교 '+review.baseDays+'일'];
 for(const key of ['T1','T2'] as const){
  if(scope!=='all'&&scope!==key)continue;
  const lines=review[key];
  result.push((key==='T1'?'T1 본관':'T2')+' · 월간 탑승구 배정\n'+(lines?lines.join('\n\n'):'월 전체의 구역별 목적지 확인 중'));
 }
 return result;
}
