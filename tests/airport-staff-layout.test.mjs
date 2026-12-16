import {koreanCompatibilitySource} from './helpers/chinese-source-compat.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>koreanCompatibilitySource(readFileSync(new URL(path,import.meta.url),'utf8'));
const glance=read('../app/airport-glance-preview.tsx');
const rawBriefing=read('../app/airport-staff-briefing.tsx');
const briefing=rawBriefing.replace(/<UiLineIcon kind="(?:week|return|month)"\/>/g,'');
assert.equal((rawBriefing.match(/<UiLineIcon /g)||[]).length,0);
const styles=read('../app/airport-staff-briefing.css');
const routeHoliday=read('../app/airport-staff-route-holiday.tsx');

test('one airport-flow heading groups the original metrics followed immediately by the staff briefing',()=>{
 assert.equal((glance.match(/>주목할 공항 흐름<\/h2>/g)??[]).length,1);
 assert.doesNotMatch(glance,/오늘 업무에서 먼저 확인|선택일 업무 지표/);
 assert.match(glance,/<section className="glance-insights"[^>]+aria-labelledby=\{overviewHeading\?'airport-staff-briefing-title':undefined\}/);
 assert.match(glance,/<h2 data-heading="section" id="airport-staff-briefing-title" className="glance-workday-heading"><span className="heading-marker" aria-hidden="true"\/>주목할 공항 흐름<\/h2>/);
 const markers=['id="airport-staff-briefing-title"','data-testid="glance-key-wait"','data-testid="glance-key-upcoming"','data-testid="glance-key-growth"','<AirportStaffBriefing ','{!flowBelowForecast&&extras}'];
 assert.ok(glance.includes('afterForecast={flowBelowForecast?flow:null}'));
 assert.ok(glance.includes('{flowBelowForecast?extras:flow}'));
 assert.equal((glance.match(/className="glance-overview-extras"/g)??[]).length,1);
 const positions=markers.map(marker=>glance.indexOf(marker));
 assert.ok(positions.every((position,index)=>position>=0&&(index===0||position>positions[index-1])));
 assert.match(glance,/data-testid="glance-key-growth"[^\n]+<\/a>\}\s*\{overviewHeading&&!flowBelowForecast&&<AirportStaffBriefing /);
 assert.equal((glance.match(/<AirportStaffBriefing /g)??[]).length,1);
 assert.doesNotMatch(briefing,/<h2|주목할 공항 흐름|aria-labelledby/,'the detail body must not create a second standalone title/region');
});

test('merged detail body keeps the two requested topics and source context',()=>{
 assert.match(briefing,/day\|\|'기준일 확인 중'/);
 assert.match(briefing,/KST 수집/);
 assert.doesNotMatch(routeHoliday,/공식 일정 확인/);
 assert.doesNotMatch(routeHoliday,/\{event\.verifiedAt\}/);
 assert.doesNotMatch(routeHoliday,/href=\{event\.sourceURL\}/);
 assert.deepEqual([...briefing.matchAll(/<h3 data-heading="subsection" className="airport-flow-item-title"><span className="heading-marker" aria-hidden="true"\/>(.*?)<\/h3>/g)].map(match=>match[1]),['<span className="airport-flow-check" aria-hidden="true">✓</span>시간·터미널','<span className="airport-flow-check" aria-hidden="true">✓</span>노선·휴일 준비']);
 for(const text of ['노선 국가 기준'])assert.ok((briefing+routeHoliday+read('../app/event-country-flights.tsx')).includes(text));
 for(const path of ['/airport${suffix}','/airport-countries${suffix}'])assert.ok(briefing.includes(path));
 assert.doesNotMatch(briefing,/품목별 확인|패션·명품|화장품·향수|주류·담배/);
 assert.match(briefing,/<StaffRouteHoliday route=\{route\} event=\{event\} flights=\{flights\} day=\{day\} lang=\{lang\}>/);
 assert.match(routeHoliday,/<details className="staff-route-details">/);
});

test('merged details span the summary grid while retaining readable source-note typography',()=>{
 assert.match(styles,/\.airport-staff-briefing\{grid-column:1\/-1;min-width:0;/);
 assert.match(styles,/\.glance-insights \.airport-staff-briefing small\{[^}]*font-size:11px;line-height:1\.7/);
 assert.match(styles,/@media\(max-width:700px\)\{\.staff-brief-grid\{grid-template-columns:1fr;/);
 assert.doesNotMatch(styles,/\.airport-staff-briefing\{[^}]*border-top:/,'no extra standalone divider above the moved detail body');
});

test('peak briefing reuses the existing departures and localizes zone counts without a new request',()=>{
 assert.match(glance,/const peak=staffDeparturePeak\(day,data\?\.departures\?\?null\)/);
 assert.match(glance,/peak=\{peak\} samePeak=\{samePeak\}/);
 assert.ok(briefing.includes('staffDepartureGateLines(peak,lang).map(raw=>'));
 assert.ok(briefing.includes("phone?raw.replace(/\\.$/,''):raw"));
 assert.ok(briefing.includes('className="staff-terminal-label"'));
 assert.ok(briefing.includes("data-terminal={label==='T1'?'T1':label==='T2'?'T2':'CONCOURSE'}"));
 assert.ok(briefing.includes('line.slice(label.length)'));
 assert.doesNotMatch(briefing,/peak\.leaders|터미널 순위를 확정|이 시간에는/);
 assert.doesNotMatch(read('../lib/airport-staff-peak.ts'),/\bfetch\s*\(|useEffect|useFlights|useLiveSummary/);
 assert.doesNotMatch(briefing,/선택일 전체 예정편·확인된 게이트 기준/);
 assert.match(briefing,/출발 예정편/);
 assert.match(briefing,/peak\.tiedHours>1/);
});

test('gate summary emphasis changes only the full-line weight, not body typography',()=>{
 assert.match(styles,/\.airport-staff-briefing \.staff-gate-summary strong\{font-size:inherit;font-weight:700\}/);
});

test('mobile source timestamp leaves one extra spacing step before the time-terminal check block',()=>{
 assert.match(styles,/\.staff-brief-heading\{margin-top:0;margin-bottom:24px;padding-top:0\}/);
});

test('requested holiday basis control is smaller while preserving its native touch target',()=>{
 assert.match(styles,/\.staff-route-details>summary\{font-size:12px;line-height:1\.7\}/);
 assert.match(styles,/\.staff-route-details>summary\{min-height:44px/);
});


test('route holiday body uses the same typography as time terminal without changing inline signs or emphasis',()=>{
 const block=styles.slice(styles.indexOf('/* Match route/holiday body copy'));
 assert.match(block,/staff-brief-grid>section>p,/);
 assert.match(block,/staff-brief-grid>section:nth-child\(2\) :is\(p,h4\)/);
 assert.match(block,/font-family:var\(--font-ui\);font-size:14px;line-height:var\(--staff-brief-body-leading\);font-weight:400/);
 assert.match(block,/--staff-brief-body-leading:1\.7\}/);
 assert.match(block,/@media\(max-width:600px\)[^]*--staff-brief-body-leading:1\.75/);
 assert.doesNotMatch(block,/color:|:is\(b|strong|change-rate|display:|margin:|padding:/);
});

test('the two direct briefing actions use the nearby calendar action type instead of card body type',()=>{
 const focusStyles=read('../app/airport-focus-preview.css');
 const shared=':is(.focus-section-heading>button,.staff-brief-grid>section>a)';
 const rules=focusStyles.split(shared);
 assert.equal(rules.length,3,'shared action type must cover default and narrow widths');
 assert.match(rules[1],/^\{[^}]*font-size:11px/);
 assert.match(rules[2],/^\{font-size:10px\}/);
 assert.doesNotMatch(styles,/\.staff-brief-grid>section>a\{[^}]*font-size/,'card layouts must not override the action typography');
 assert.doesNotMatch(styles,/\.staff-brief-grid :is\(p,h4,a\)\{/, 'keep footer actions out of the body cascade');
});
