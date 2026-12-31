import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import test from "node:test";
import {runInNewContext} from 'node:vm';

async function renderPath(path, documentLanguage = "ko", readStored) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${Math.random()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(`http://localhost${path}`, { headers: { accept: "text/html", "x-rpk-document-language": documentLanguage } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {}, exports: readStored ? {SummaryCache:{fetch:readStored}} : undefined },
  );
}

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test('production About smoke accepts the actual built server-rendered product',async()=>{
  const response=await renderPath('/ko/about'),workflow=await read('../.github/workflows/site-smoke.yml');
  const helper=workflow.match(/\/\/ BEGIN ABOUT CONTENT CONTRACT([\s\S]*?)\/\/ END ABOUT CONTENT CONTRACT/)?.[1]??'';
  const predicate=workflow.match(/check\("about page is live", (.+), `status /)?.[1];
  assert.ok(predicate,'the real production predicate must be checked against the product');
  const check=runInNewContext(`${helper}\n(status,html)=>{const about={status};const aboutHtml=html;return ${predicate};}`);
  assert.equal(check(response.status,await response.text()),true,'About copy changes must keep the production content contract in sync before deployment');
});

test('only the public airport analysis document permits same-origin framing',async()=>{
  for(const path of ['/airport-period/frame.html','/airport-period/frame','/airport-period/frame/','/airport-period/frame-zh.html','/airport-period/frame-zh','/airport-period/frame-zh/']){
    const response=await renderPath(path);
    if(path.endsWith('/')&&response.status===308){
      assert.equal(response.headers.get('location'),path.slice(0,-1));
      continue; // The canonical document's policy is asserted above.
    }
    const csp=response.headers.get('content-security-policy');
    assert.match(csp,/frame-ancestors 'self'(?:;|$)/,path);
    assert.match(csp,/script-src 'self';/,path);
    assert.doesNotMatch(csp,/https:|\*/,path);
    assert.equal(response.headers.get('x-frame-options'),'SAMEORIGIN',path);
    assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow',path);
  }
  for(const path of ['/ko','/zh','/airport-period/unreviewed.html']){
    const page=await renderPath(path);
    assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.equal(page.headers.get('x-frame-options'),'DENY');
  }
  const headers=await read('../public/_headers');
  for(const path of ['/airport-period/frame.html','/airport-period/frame','/airport-period/frame/','/airport-period/frame-zh.html','/airport-period/frame-zh','/airport-period/frame-zh/']){
    const block=headers.split('\n\n').find(block=>block.split('\n').includes(path));
    assert.ok(block,`${path} must also protect direct Workers assets`);
    assert.match(block,/frame-ancestors 'self'/);assert.match(block,/X-Frame-Options: SAMEORIGIN/);
  }
});

test('preparation reviewed sources render in the visible initial document outside streamed hidden containers',async()=>{
  const response=await renderPath('/ko/airport-prepare');assert.equal(response.status,200);
  const html=await response.text(),target=html.indexOf('data-testid="arrival-reviewed-overview"');
  assert.match(html,/<h1[^>]*><span[^>]*><\/span>국가별 입국 면세 한도<\/h1>/);assert.ok(target>0);
  const stack=[],voids=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  for(const match of html.slice(0,target).matchAll(/<\/?([a-z][\w-]*)\b[^>]*>/gi)){
    const name=match[1].toLowerCase(),tag=match[0];
    if(tag.startsWith('</')){const index=stack.findLastIndex(item=>item.name===name);if(index>=0)stack.splice(index);}
    else if(!voids.has(name)&&!tag.endsWith('/>'))stack.push({name,tag});
  }
  assert.equal(stack.filter(item=>/\shidden(?:\s|[=>])|display:\s*none|visibility:\s*hidden/.test(item.tag)).length,0,'guide must be visible without scripts that reveal streamed containers');
  assert.ok(stack.some(item=>item.tag.includes('id="arrival-allowances"')));
});

test("Naver verification is rendered once in the head for every language when configured", async () => {
  // Run with the same NAVER_SITE_VERIFICATION value used for the build.
  // The default CI build also verifies that an absent value emits no empty tag.
  const expected = process.env.NAVER_SITE_VERIFICATION?.trim();
  for (const language of ["ko", "en", "zh", "ja"]) {
    const response = await renderPath(`/${language}`, language === "zh" ? "zh-CN" : language);
    assert.equal(response.status, 200);
    const html = await response.text();
    const tags = html.match(/<meta\b[^>]*name="naver-site-verification"[^>]*>/g) ?? [];
    assert.equal(tags.length, expected ? 1 : 0, language);
    if (expected) {
      assert.equal(tags[0].match(/content="([^"]*)"/)?.[1], expected, language);
      assert.ok(html.slice(0, html.indexOf("</head>")).includes(tags[0]), language);
    }
  }
});

/**
 * One unavailable upstream must never take the public API down with it.
 *
 * The collectors write to D1 and the API reads from D1, so a provider outage
 * can only ever mean "some rows are older", never an HTTP 500. This exercises
 * the worst case the request path can reach — no database binding at all —
 * and requires a 200 with honest nulls rather than fabricated zeros.
 */
test("public endpoints stay available and never fabricate zeros when a source is down", async () => {
  const call = async (path) => {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url);
    workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${Math.random()}`);
    const { default: worker } = await import(workerUrl.href);
    return worker.fetch(
      new Request(`http://localhost${path}`, { headers: { accept: "application/json" } }),
      { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
      { waitUntil() {}, passThroughOnException() {} },
    );
  };

  // This harness runs the Worker with no D1 binding at all, which is the
  // "database unreachable" case rather than the "a source is degraded" one.
  // Health must say so over HTTP: answering 200 here is exactly what let the
  // 2026-09-01 quota outage look healthy while the site served no data.
  const healthResponse = await call("/api/health");
  assert.equal(healthResponse.status, 503, "an unreachable database must not be reported as healthy");
  assert.notEqual(healthResponse.status, 500, "it is unavailable, not a crash");
  const healthBody = await healthResponse.json();
  assert.equal(healthBody.app, "ok");
  assert.equal(healthBody.database, "unavailable");
  assert.ok(Array.isArray(healthBody.sources));

  const summaryResponse = await call("/api/live/summary");
  assert.equal(summaryResponse.status, 200, "a degraded source must never turn the live summary into a 500");
  assert.equal(summaryResponse.headers.get("cache-control"), "no-store", "an outer D1 failure must never enter the edge cache");
  const summary = await summaryResponse.json();
  // Honest absence, never a zero that would read as a real measurement.
  assert.equal(summary.airport.todayExpectedPassengersTotal, null);
  assert.equal(summary.airport.departuresTrackedToday, null);
  assert.equal(summary.airport.remainingExpectedPassengers, null);
  assert.equal(summary.airport.forecastCoverage.all, "UNAVAILABLE");
  // The 입국 screen reads the same fields the departure one does, so a
  // degraded payload must carry the whole shape with nothing invented.
  assert.deepEqual(summary.airport.arrivalForecast, {
    todayExpectedPassengersTotal: null,
    todayExpectedPassengersByTerminal: {},
    nextExpectedTimeBand: null,
    peakExpectedTimeBand: null,
    peakExpectedTimeBandByTerminal: {},
    passengerForecastTimeline: [],
    passengerForecastTimelineByTerminal: {},
    passengerForecastRetrievedAt: null,
    forecastCoverage: { all: "UNAVAILABLE", byTerminal: {} },
  });

  // STALE is a real source status, so the health contract must allow it.
  const contracts = await read("../lib/contracts.ts");
  assert.match(contracts, /"LIVE", "STALE"/);
  const collector = await read("../lib/collector.ts");
  assert.match(collector, /export type SourceHealthStatus = "LIVE" \| "STALE" \| "MISSING" \| "ERROR" \| "OFFICIAL_HISTORICAL";/);
  assert.match(collector, /consecutive_failures = CASE WHEN excluded\.status IN \('ERROR', 'STALE'\)/);
});

test("Store Dynamics ships as a stored, compact, four-language historical block", async () => {
  const route = await read("../app/api/live/summary/route.ts");
  const live = await read("../app/live-signals.tsx");
  const airportSignals = await read("../app/airport-live-signals.tsx");
  for (const field of [
    "overall_store_count AS totalStoreCount", "ordinary_store_count AS ordinaryStoreCount",
    "franchise_store_count AS franchiseStoreCount", "opening_store_count AS openingCount",
    "opening_rate_tenths_percent AS openingRateTenthsPercent", "closure_store_count AS closureCount",
    "closure_rate_tenths_percent AS closureRateTenthsPercent", "trade_area_name AS tradeAreaName",
  ]) assert.ok(route.includes(field), field);
  assert.match(route, /FROM seoul_store_dynamics/);
  assert.match(route, /ORDER BY quarter_code DESC LIMIT 1/);
  assert.doesNotMatch(route, /openapi\.seoul\.go\.kr|VwsmTrdarStorQq/,
    "a public page request must read D1 only, never the official provider");
  for (const wording of [
    "점포 현황", "Store openings and closures", "店铺开业与歇业", "店舗の開業・廃業",
    "서울시 상권분석서비스", "Official quarterly historical data",
  ]) assert.ok(live.includes(wording), wording);
  assert.match(live, /data-signal-key="store-dynamics"/);
  // Phase B v1 publishes counts only. The stored *_rate_tenths_percent columns
  // are a KORETAIL-derived ratio, never an official area-wide 개/폐업률, so
  // neither the public API projection nor the UI may carry them.
  assert.doesNotMatch(`${live}\n${airportSignals}`, /RateTenthsPercent/, "the UI must not receive or render an area-wide rate");
  const projection = route.slice(route.indexOf("isValidStoredStoreDynamics(area, row)"));
  assert.doesNotMatch(projection.slice(0, projection.indexOf("foreignPresence,")), /RateTenthsPercent/,
    "the public summary projection must not expose the derived ratio");
});

test("renders the KORETAIL production shell", async () => {
  const response = await renderPath("/ko");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  // The home is the airport glance (PR #357) and carries its approved title.
  assert.match(html, /<title>코리테일 KORETAIL \| 인천공항 항공편·여객 흐름·여행 준비 정보<\/title>/i);
  assert.doesNotMatch(html, /codex-preview/i);
  // "내 브리핑" used to pass only through the retired meta description; the page itself is the glance.
  assert.match(html, /<h1 data-heading="page"><span class="heading-marker" aria-hidden="true"><\/span>인천공항 한눈에<\/h1>/);
  assert.doesNotMatch(html, /<section[^>]+class="demand-home"/);
  assert.match(html, /KORETAIL/);
});

test("retired Seoul routes redirect before data in all four locales", async () => {
 for(const locale of ["ko","en","zh","ja"])for(const slug of ["myeongdong","hongdae","seongsu","itaewon","today","where-to","consumption","forecast","predictions","tourism-desk",...["myeongdong","hongdae","seongsu","itaewon"].map(area=>`tourism-desk/${area}`)])for(const [query,expectedSearch] of [["?area=hongdae&date=2026-10-01","?date=2026-10-01"],["?date=2026-02-30&area=hongdae",""],["?date=2026-10-01&date=2026-10-02",""],["?area=hongdae",""]]){
  const path=`/${locale}/${slug}`,response=await renderPath(`${path}${query}`,locale);
  assert.equal(response.status,308,path);
  const location=new URL(response.headers.get("location"),"http://localhost");
  assert.equal(location.pathname,`/${locale}`,path);
  assert.equal(location.search,expectedSearch,path+query);
  assert.doesNotMatch(await response.text(),/class="tourism-background-values"|class="demand-card"|class="commercial-miniature-card"/);
 }
});

test("business remains an airport-only server-rendered shared surface", async () => {
 for(const locale of ["ko","en","zh","ja"])for(const query of ["","?place=area&area=hongdae","?place=airport&terminal=T2&side=EAST"]){
  const path=`/${locale}/business${query}`,response=await renderPath(path,locale);
  assert.equal(response.status,200,path);
  const html=await response.text(),body=html.slice(html.indexOf("<body")).replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,"");
  assert.match(body,/class="view-section business-view"/,path);
  assert.match(body,/data-testid="business-prep" data-place="airport"/,path);
  assert.match(body,/data-testid="prep-place"/,path);
  assert.match(body,/data-testid="industry-guide"/,path);
  assert.doesNotMatch(body,/명동|홍대|성수|이태원|Myeongdong|Hongdae|Seongsu|Itaewon|明洞|弘大|圣水|梨泰院|聖水/,path);
  assert.doesNotMatch(body,/class="business-history"|class="area-current-brief"/,path);
 }
});

/**
 * The product must not ship placeholder values dressed as data.
 *
 * Earlier releases shipped a fabricated 0–100 demand index, sample "recommended
 * times", a hardcoded flight list and captions such as "예시 오늘". Each looked
 * exactly like a real reading. This test fails if any of them return.
 */
test("no placeholder or sample values are presented as data anywhere in the product", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  const airportView = await read("../app/airport-view.tsx");
  const monthRangePicker = await read("../app/month-range-picker.tsx");
  const live = await read("../app/live-signals.tsx");
  const airportSignals = await read("../app/airport-live-signals.tsx");
  const data = await read("../app/retailpulse-data.ts");
  // The airport view and the month picker were split out of the shell, and the
  // airport screens out of live-signals, on 2026-10-11: the surface is the sum.
  const shell = `${page}\n${airportView}\n${monthRangePicker}`;
  const surface = `${shell}\n${live}\n${airportSignals}\n${data}`;

  for (const banned of [
    "예시 오늘", "예시 내일", "예시 날짜", "예시 추천", "예시 수요지수", "예시 입력", "예시 데이터",
    "SAMPLE TODAY", "SAMPLE TOMORROW", "SAMPLE DATE", "SAMPLE TIME", "SAMPLE INPUT", "SAMPLE RECOMMENDED TIME",
    "DEMO INDEX", "DEMO DEMAND INDEX", "DEMO FORECAST", "DEMO OBSERVED", "DEMO PREVIEW", "DEMO · NOT LIVE",
    "示例今天", "示例明天", "示例日期", "示例推荐", "演示需求指数", "演示指数",
    "サンプル今日", "サンプル明日", "サンプル日付", "サンプル時間", "デモ需要指数", "デモ指数",
    "demoFlights", "demoDemandCohort", "demoNowAvailable",
  ]) {
    assert.doesNotMatch(surface, new RegExp(banned.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `"${banned}" must not ship`);
  }

  // The fabricated cohorts themselves are gone from the data module, not merely
  // hidden behind a flag that a later edit could flip back on.
  assert.doesNotMatch(data, /export const demoFlights/);
  assert.doesNotMatch(shell, /\{false && </, "dead false-gated UI must be deleted, not left in place");
  assert.doesNotMatch(surface, /api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com/i);
});

test("uses KORETAIL across the public brand surfaces", async () => {
  const publicBrand = [
    await read("../app/retailpulse-app.tsx"),
    await read("../app/airport-view.tsx"),
    await read("../app/layout.tsx"),
    await read("../app/seo-config.ts"),
    await read("../public/manifest.webmanifest"),
  ].join("\n");

  for (const required of ["KORETAIL", "Retail Demand Signals for Korea"]) {
    assert.match(publicBrand, new RegExp(required));
  }
  for (const formerPublicBrand of [
    "RETAILPULSE KOREA", "RetailPulse Pro", "MY RETAILPULSE",
    "RetailPulse에서 할 수 있는 것", "WHAT YOU CAN DO WITH RETAILPULSE",
    "RetailPulse可以做什么", "RetailPulseでできること", "RetailPulse Seoul",
  ]) assert.doesNotMatch(publicBrand, new RegExp(formerPublicBrand, "i"));
});

/**
 * The two decorative Seoul photographs were removed at the owner's request:
 * no licence or provenance record existed for either, and an unverified
 * third-party photo is product risk for no informational gain. The social
 * card image was derived from the same photograph, so it went with them.
 *
 * This guard is the reason they cannot quietly come back — a decorative photo
 * is easy to re-add and hard to notice in review.
 */
test("no decorative photograph of unverified origin is served", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  const airportView = await read("../app/airport-view.tsx");
  const monthRangePicker = await read("../app/month-range-picker.tsx");
  const seo = await read("../app/seo-config.ts");
  const layout = await read("../app/layout.tsx");
  const styles = await read("../app/globals.css");

  for (const source of [page, airportView, monthRangePicker, seo, layout, styles]) {
    for (const asset of ["seoul-hangang", "seoul-hanok", "retailpulse-korea-og"]) {
      assert.doesNotMatch(source, new RegExp(asset));
    }
    assert.doesNotMatch(source, /pinterest|pinimg/i, "no third-party image host may be referenced");
  }

  // Dead layout left behind by a removed image is its own defect: a fixed
  // height around nothing renders as an unexplained gap.
  assert.doesNotMatch(styles, /hero-visual|about-visual/,
    "the containers that only existed to hold those photos must be gone too");
});

test("keeps the four-language fonts as bounded static assets", async () => {
  const css = await read("../app/globals.css");
  const assets = [
    ["koretail-sans-variable.woff2", 300_000],
    // Each CJK face also carries the current official Airport facility
    // corpus and every registry-country display name. Keep that dynamic-text
    // safety net bounded rather than allowing a silent full-font expansion.
    ["noto-sans-jp-400.woff2", 320_000],
    ["noto-sans-jp-600.woff2", 320_000],
    ["noto-sans-sc-400.woff2", 320_000],
    ["noto-sans-sc-600.woff2", 320_000],
  ];
  for (const [file, maximumBytes] of assets) {
    assert.match(css, new RegExp(`/fonts/${file.replaceAll(".", "\\.")}`));
    const asset = await stat(new URL(`../public/fonts/${file}`, import.meta.url));
    assert.ok(asset.size > 20_000, `${file} should contain real glyph data`);
    assert.ok(asset.size < maximumBytes,
      `${file} should stay outside the Worker and below ${maximumBytes} bytes`);
  }
  // Official event titles and descriptions change independently of a code
  // release, so Pretendard must cover every modern Hangul syllable. It ships as
  // Pretendard's own unmodified dynamic-subset slices: the page downloads only
  // the slices whose unicode-range holds the characters it draws, not 2 MB.
  const manifest = JSON.parse(await readFile(new URL("./fixtures/pretendard-slices.json", import.meta.url), "utf8"));
  const names = Object.keys(manifest);
  assert.equal(names.length, 92);
  const covered = new Set();
  for (const name of names) {
    const bytes = await readFile(new URL(`../public/fonts/pretendard/${name}`, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), manifest[name],
      `${name} retains Pretendard's Reserved Font Name and must stay byte-identical to upstream`);
    assert.ok(bytes.length < 60_000, `${name} is one small slice, not a whole face`);
    const rule = css.match(new RegExp(`/fonts/pretendard/${name.replaceAll(".", "\\.")}"\\) format\\("woff2"\\);[^}]*?unicode-range:\\s*([^;]+);`, "s"));
    assert.ok(rule, `${name} needs its unicode-range rule`);
    for (const part of rule[1].split(",")) {
      const [from, to = from] = part.trim().slice(2).split("-").map((hex) => parseInt(hex, 16));
      for (let code = from; code <= to; code++) covered.add(code);
    }
  }
  for (let code = 0xAC00; code <= 0xD7A3; code++) assert.ok(covered.has(code), `Hangul U+${code.toString(16)} must be served by some slice`);
  assert.doesNotMatch(css, /\/fonts\/pretendard-variable\.woff2/, "the 2 MB whole face is gone from the stylesheet");
});

test("uses one locale-aware font family and only supported UI weights", async () => {
  const css = await read("../app/globals.css");
  assert.match(css, /--font-ui:\s*"KORETAIL Sans Variable"/);
  assert.match(css, /\.app\.lang-ja\s*{[^}]*--font-ui:\s*"Noto Sans JP Variable"/s);
  assert.match(css, /\.app\.lang-zh\s*{[^}]*--font-ui:\s*"Noto Sans SC Variable"/s);
  assert.match(css, /--weight-regular:\s*400/);
  assert.match(css, /--weight-strong:\s*600/);

  // October 3 owner exception: only compact headline/readout numbers use 700.
  const headlineRules = /(?:\.flow-readout strong|\.prediction-view \.outlook-value)\s*{[^}]*font-weight:\s*700;[^}]*}/g;
  assert.equal([...css.matchAll(headlineRules)].length, 2, "bold exception is limited to the two approved number roles");
  const uiCss = css.replace(/@font-face\s*{[^}]*}/gs, "").replace(headlineRules, "");
  const declarations = [...uiCss.matchAll(/font-weight:\s*([^;]+);/g)]
    .map((match) => match[1].trim());
  assert.ok(declarations.length > 20, "the guard must inspect the real UI stylesheet");
  assert.deepEqual(
    [...new Set(declarations)].sort(),
    ["var(--weight-regular)", "var(--weight-strong)"],
  );
});

test("ships every product surface in four languages without a runtime LLM dependency", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  // The airport screen is its own client component since 2026-10-11, mounted by
  // the shell: the shell and that view together are the client surface.
  const airportView = await read("../app/airport-view.tsx");
  // The today screen's signals (date navigator, scope note, home brief or the
  // area's signals) are one component in live-signals.tsx since 2026-10-14, so
  // the shell can load them with that screen: it is part of the shell surface.
  const live = await read("../app/live-signals.tsx");
  assert.match(live, /export function TodaySignals\(/);
  const todaySignals = live.slice(live.indexOf("export function TodaySignals("));
  const shell = `${page}\n${airportView}\n${todaySignals}`;
  const data = await read("../app/retailpulse-data.ts");
  // Business-type copy lives beside the other domain data rather than in the
  // client components, so the four-language surface spans all of these files.
  // The business-type names live in lib/industry-ids.ts, which the guidance reads.
  const guidance = `${await read("../lib/industry-guidance.ts")}\n${await read("../lib/industry-ids.ts")}`;
  const product = `${shell}\n${data}\n${guidance}`;
  for (const required of [
    "InsightsView", "AirportView", "BusinessView", "BusinessHistoryView",
    "SiteUsageGuide", "MoreView", "BusinessPrep", "IndustryGuide", "MetricExplainer",
    "AirportTodaySummary", "HomeTodayBrief", "FlightBoard", "DateNavigator",
    "简体中文", "日本語",
  ]) assert.match(shell, new RegExp(required));
  assert.doesNotMatch(page, /ProModal|business-pro|KORETAIL · NEXT/);
  for (const feature of [
    "출국장 공식 예상 승객", "OFFICIAL HISTORICAL", "T1", "T2",
    "뷰티·화장품", "패션·잡화", "식음료·카페",
    "INCHEON DEPARTURE HALL CONGESTION", "INCHEON ARRIVAL HALL STATUS",
    "INCHEON DUTY-FREE FACILITIES", "NAVER DATALAB",
  ]) assert.match(product, new RegExp(feature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("keeps official airport totals exact and does not invent terminal shares", async () => {
  const data = await read("../app/retailpulse-data.ts");
  assert.match(data, /month: "2026-07"/);
  assert.match(data, /all: \{ arrival: 3199990, departure: 3364748 \}/);
  assert.match(data, /T1: \{ arrival: 1554721, departure: 1639145 \}/);
  assert.match(data, /T2: \{ arrival: 1645269, departure: 1725603 \}/);
  assert.match(data, /no proportional allocation is used/i);
});

test("keeps gate and duty-free intelligence within official data boundaries", async () => {
  const live = await read("../app/live-signals.tsx");
  const data = await read("../app/retailpulse-data.ts");
  const pressure = await read("../lib/airport-pressure.ts");
  assert.match(pressure, /flight\.status === "cancelled"/);
  assert.match(pressure, /physicalFlightId/);
  assert.match(pressure, /gateFreshnessMinutes/);
  assert.match(pressure, /options\.gateZones \?\? \[\]/);
  // A gate ranking counts flights; it must never be presented as passenger crowding.
  assert.match(live, /출국장 대기시간과는 다른 정보입니다/);
  assert.match(live, /출국장 체크포인트 관측 · 탑승 게이트 아님/);
  assert.match(data, /T1 checkpoints 1–6 · T2 planned/);
  assert.match(data, /not store footfall/i);
});

test("ships the V5 operational, SEO, roadmap, and QA documents", async () => {
  for (const file of [
    "production-handoff.md", "data-source-matrix.md", "historical-backfill-plan.md",
    "qa-report.md", "qa-report-v5.md", "live-readiness.md", "seo-handoff.md",
    "product-roadmap.md", "gate-retail-data-audit.md", "feature-map-v5-5.md",
    "qa-report-v5-5.md", "qa-report-v5-6.md", "qa-report-v5-7.md", "api-key-audit.md",
    "growth-validation-plan.md", "qa-report-v5-8.md", "competitor-audit.md",
    "forecast-target-registry.md", "forecast-contract.md", "outcome-contract.md",
    "no-leakage-policy.md", "zero-cost-policy.md", "forecast-validation-plan.md",
    "30-60-90-plan.md",
  ]) {
    const body = await read(`../docs/archive/work-v6.1/${file}`);
    assert.ok(body.length > 500, `${file} should contain a substantive handoff`);
  }
});

test("ships localized indexable routes and technical SEO files", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  const seo = await read("../app/seo-config.ts");
  const localePage = await read("../app/[locale]/page.tsx");
  const localizedRoute = await read("../app/[locale]/[slug]/page.tsx");
  const robots = await read("../app/robots.ts");
  const sitemap = await read("../app/sitemap.ts");
  for (const locale of ["ko", "en", "zh", "ja"]) assert.match(seo, new RegExp(`\\b${locale}\\b`));
  for (const slug of ["myeongdong", "hongdae", "seongsu", "airport", "business", "history", "more"]) {
    assert.match(seo, new RegExp(slug));
  }
  assert.match(localePage, /generateMetadata/);
  assert.match(localizedRoute, /generateStaticParams/);
  assert.match(robots, /sitemap:/);
  assert.match(sitemap, /seoLocales\.flatMap/);
  assert.match(sitemap, /standaloneSeoSlugs(\.filter\([^\n]*?\))?\.map/);
  assert.match(sitemap, /!airportOnlyDestination\(locale, slug\)/);
  assert.doesNotMatch(sitemap, /tourismDeskAreas\.map/);
  assert.match(page, /document\.title = title/);
  assert.match(page, /link\[rel="canonical"\]/);
  assert.match(page, /hreflang="x-default"/);
});

test("labels the S2 signal as delayed official data in all four languages", async () => {
  const signals = await read("../app/live-signals.tsx");
  const route = await read("../app/api/live/summary/route.ts");
  for (const phrase of [
    "단기외국인 생활인구", "Short-stay foreign living population",
    "短期停留外国人生活人口", "短期滞在外国人生活人口",
    "지연 공개", "delayed publication", "延迟发布", "遅延公開",
    "실시간 아님", "not real-time", "非实时", "リアルタイムではありません",
  ]) assert.match(signals, new RegExp(phrase));
  assert.match(signals, /OFFICIAL DATA SIGNALS · KST/);
  assert.doesNotMatch(`${signals}\n${await read("../app/airport-live-signals.tsx")}`, /OFFICIAL LIVE SIGNALS/);
  assert.match(route, /FROM seoul_foreign_presence_area/);
  assert.match(route, /product_version AS productVersion/);
  assert.match(route, /record_origin AS freshness/);
  assert.match(route, /quality_status AS qualityStatus/);
  assert.ok((route.match(/source_id = \?/g) ?? []).length >= 2);
  assert.ok((route.match(/product_version = \?/g) ?? []).length >= 2);
  assert.ok((route.match(/mapping_version = \?/g) ?? []).length >= 2);
  assert.match(route, /record_origin = 'OFFICIAL_HISTORICAL'/);
  assert.match(route, /quality_status = 'VALID'/);
  assert.match(signals, /if \(block\?\.foreignPresence\)/);
  const foreignBlock = signals.match(/if \(block\?\.foreignPresence\) \{([\s\S]*?)\n  \}/)?.[1] ?? "";
  assert.ok(foreignBlock.length > 0);
  assert.doesNotMatch(foreignBlock, /trend|delta|arrow|DEMO|↑|↓|%/i);
  assert.match(signals, /maximumFractionDigits: 0/);
});

test("keeps departure congestion in Airport detail and removes it from Seoul demand signals", async () => {
  const signals = await read("../app/live-signals.tsx");
  const airportSignals = await read("../app/airport-live-signals.tsx");
  // LiveSignals is the last declaration in the file since the airport screens
  // moved to airport-live-signals.tsx, so the Seoul component runs to its end.
  const areaSignals = signals.match(/export default function LiveSignals[\s\S]*$/)?.[0] ?? "";
  assert.ok(areaSignals.length > 0);
  assert.doesNotMatch(areaSignals, /congestionByTerminal|terminalOrder|key: `airport_|key: `forecast_|key: "airport_flights"/);
  assert.match(airportSignals, /rankCurrentDepartureHallCheckpoints/,
    "Airport detail must retain its observed departure-checkpoint data");
  assert.match(airportSignals, /airportTodayText\.current\[lang\]/,
    "Airport detail must retain its departure-hall label");
});

test("A5 arrival forecast replaces Seoul departure rows with compact, coverage-safe inbound signals", async () => {
  const signals = await read("../app/live-signals.tsx");
  const route = await read("../app/api/live/summary/route.ts");
  const airportSignals = await read("../app/airport-live-signals.tsx");
  const areaSignals = signals.match(/export default function LiveSignals[\s\S]*$/)?.[0] ?? "";
  assert.ok(areaSignals.length > 0);
  assert.match(route, /arrivalForecast/);
  assert.match(route, /passengerForecast: upcomingForecast/);
  assert.match(route, /is_aggregate = 1/);
  assert.match(route, /direction IN \('departure', 'arrival'\)/);
  assert.match(areaSignals, /key: "arrival_today"/);
  assert.match(areaSignals, /key: "arrival_next"/);
  assert.match(areaSignals, /key: "arrival_peak"/);
  assert.match(areaSignals, /arrival\.forecastCoverage\.all === "COMPLETE"/);
  for (const phrase of [
    "오늘 예상 입국객", "Expected arrivals today", "今日预计入境旅客", "今日の予想入国者数",
    "다음 시간대 예상 입국객", "Next-band expected arrivals", "下一时段预计入境旅客", "次の時間帯の予想入国者数",
    "오늘 예상 입국객 최다 시간", "Expected arrival peak today", "今日预计入境高峰", "今日の予想入国ピーク",
    "서울의 특정 지역과 직접 연결되지 않는 배경 참고", "실제 서울 방문객 수 아님",
  ]) assert.match(signals, new RegExp(phrase));
  assert.doesNotMatch(`${signals}\n${airportSignals}`, /서울 소비 수요의 선행 참고 신호/);
  assert.doesNotMatch(areaSignals, /실시간 입국객|현재 입국객|실제 입국객|실측 입국객/);
  assert.doesNotMatch(route, /\bfetch\(/, "the summary must reuse D1 and never add an airport provider call");
});

test("airport detail UI uses editorial rows, friendly checkpoints and honest partial-state copy", async () => {
  const signals = await read("../app/live-signals.tsx");
  const airportSignals = await read("../app/airport-live-signals.tsx");
  const checkpoints = await read("../app/airport-checkpoint-schematic.tsx");
  const css = await read("../app/globals.css");
  assert.match(airportSignals, /AirportGatePillars/);
  assert.match(airportSignals, /AirportCheckpointSchematic/);
  assert.match(checkpoints, /friendlyCheckpointName\(row\.zone,\s*lang\)/);
  assert.match(checkpoints, /terminalRows\.map/);
  assert.match(airportSignals, /rankCurrentDepartureHallCheckpoints/);
  assert.match(signals, /일부 시간대가 누락되어 하루 전체 합계와 최다 시간은 표시하지 않습니다/);
  assert.match(await read("../app/airport-gate-pillars.tsx"), /data-testid="gate-pillar-model"/);
  assert.match(css, /\.airport-composition-panel/);
  assert.match(css, /\.airport-gate-row/);
});

/**
 * The busiest-gate list must rank several gates, not crown a single winner:
 * one gate out of hundreds of departures says almost nothing on its own.
 */
test("the approved gate model ranks complete API rows and retains every tied leader", async () => {
  const signals = await read("../app/live-signals.tsx");
  const airportSignals = await read("../app/airport-live-signals.tsx");
  const summary = await read("../lib/airport-today-summary.ts");
  assert.match(summary, /busyDepartureGates: coverage >= minimumCoverage \? ranked\.slice\(0, 5\) : \[\]/);
  const model = await read("../app/airport-gate-pillars.tsx");
  assert.match(airportSignals, /AirportGatePillars/);
  // Keep the date and exact terminal scope for a held-schedule gap.
  assert.match(model, /useFlights\(date, terminal\)/);
  assert.match(model, /leadingGates\(gates\)/);
  assert.match(signals, /terminalGateColumn/);
  assert.match(signals, /departuresColumn/);
  // Coverage gating stays: a ranking built on partial gate data is withheld.
  assert.match(model, /loaded\.payload\.truncated/);
});

test("current briefs use existing official forecasts and deterministic editorial copy without runtime AI", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  const airportView = await read("../app/airport-view.tsx");
  const signals = await read("../app/live-signals.tsx");
  const route = await read("../app/api/live/summary/route.ts");
  const brief = await read("../lib/current-brief.ts");
  assert.match(signals, /buildAreaCurrentBrief/);
  assert.match(signals, /buildAirportCurrentBrief/);
  assert.match(signals, /home-area-brief-rows/);
  assert.match(route, /seoul_realtime_forecast/);
  assert.match(route, /realtimeForecast:/);
  assert.match(brief, /umbrellaProbability: 50/);
  assert.match(brief, /checkRainProbability: 30/);
  assert.doesNotMatch(brief, /OpenAI|Anthropic|Gemini|Cloudflare AI/);
  assert.doesNotMatch(`${page}\n${airportView}`, /20:42 KST|예시 날짜|SAMPLE DATE|示例日期|サンプル日付/);
});

test("each Seoul area view opens with its shared range-preserving demand card", async () => {
  const signals = await read("../app/live-signals.tsx");
  const card = await read("../app/area-demand-card.tsx");
  assert.match(card, /className="current-brief area-current-brief demand-card"/);
  assert.match(card, /buildAreaCurrentBrief/);
  assert.match(card, /peopleRange\(realtime, lang\)/);
  assert.match(card, /PopulationFlow points=\{points\}/);
  const detail = signals.slice(signals.indexOf("export default function LiveSignals"));
  assert.ok(detail.indexOf("<AreaDemandCard") < detail.indexOf('id="live-signals-title"'));
});

/**
 * Seoul publishes a rolling 12-hour forecast, so late in the day every band it
 * publishes lands on tomorrow. The brief must state the day rather than clip
 * the horizon to "today" and report a live forecast as missing.
 */
test("the Seoul brief states which day a forecast peak falls on", async () => {
  const brief = await read("../lib/current-brief.ts");
  const signals = await read("../app/live-signals.tsx");
  assert.match(brief, /dayOffset/);
  assert.match(brief, /export type ForecastDayOffset/);
  assert.doesNotMatch(brief, /kstDay\(row\.targetAt\) === todayKst/, "the horizon must not be clipped to today");
  assert.match(signals, /const dayWord: Record<ForecastDayOffset/);
  for (const phrase of ["오늘", "내일", "tomorrow", "明天", "明日"]) {
    assert.match(signals, new RegExp(phrase));
  }
});

test("the header date comes from the data on screen and long status text never uses the number size", async () => {
  // The header chip lives with the summary reader in live-summary.tsx since 2026-10-14
  // (every screen shows it; the Seoul signals load only with the screens that show them).
  const signals = await read("../app/live-summary.tsx");
  // The departure summary grid lives in airport-live-signals.tsx since 2026-10-11.
  const airportSignals = await read("../app/airport-live-signals.tsx");
  const css = await read("../app/globals.css");
  // The chip renders the service day the server reported, and stays silent
  // without data, so the page can never claim a date it did not receive.
  assert.match(signals, /export function KstTodayChip/);
  assert.match(signals, /if \(!summary\?\.serviceDateKst\) return null;/);
  assert.match(signals, /timeZone: "Asia\/Seoul", month: "long", day: "numeric", weekday: "short"/);

  // A status sentence is not a number. Rendering it at the KPI number size
  // pushed "오늘 전체 시간대 확인 불가" onto a second line and into the next block.
  assert.match(airportSignals, /data-kind=\{expectedTotal === null \? "status" : "value"\}/);
  assert.match(airportSignals, /data-kind=\{peak \? "value" : "status"\}/);
  assert.match(css, /\.airport-today-grid strong\[data-kind="status"\]/);
  const statusRule = css.match(/\.airport-today-grid strong\[data-kind="status"\] \{([^}]*)\}/)?.[1] ?? "";
  assert.match(statusRule, /word-break: keep-all/);
  assert.match(statusRule, /line-height: 1\.4/);

  assert.match(airportSignals, /const sharesOneFreshness = distinctFreshness\.length <= 1;/);
  assert.match(airportSignals, /className="metric-freshness"/);
  // Freshness stays the quietest text on the card, but the white-first type
  // floor is 10px: nothing on the site is drawn smaller than that any more.
  assert.match(css, /\.airport-today-grid small\.metric-freshness \{[^}]*font-size: 10px/);
  assert.doesNotMatch(css, /font-size: *(?:[0-9]|[0-9]\.[0-9]+)px/, "no font-size below 10px anywhere in the stylesheet");
});

/**
 * A retrieval moment and a summed window are different questions.
 *
 * Production showed "지금부터 오늘 끝까지 12,933명" stamped "08:42 기준" while
 * the sentence above it said the sum began at 14:00. Both times were true —
 * 08:42 was when the official forecast was fetched, 14:00 was where the sum
 * started — but one word was carrying both meanings, so the card read as a
 * contradiction. Each stamp now names its own kind, and a window is a range.
 */
test("a collection time and a summed window are never worded as the same thing", async () => {
  const signals = await read("../app/live-signals.tsx");
  // The departure summary, where these stamps are rendered, moved to
  // airport-live-signals.tsx on 2026-10-11.
  const airportSignals = await read("../app/airport-live-signals.tsx");
  const brief = await read("../lib/current-brief.ts");

  assert.match(brief, /export type FreshnessKind = "basis" \| "collected" \| "observed" \| "plain";/);
  // Retrievals say retrieval; provider observations say observation.
  assert.match(airportSignals, /formatHumanFreshness\(value, nowIso, lang, "collected"\)/);
  const checkpoints = await read("../app/airport-checkpoint-schematic.tsx");
  assert.match(checkpoints, /<time dateTime=\{row\.observedAt\}>\{stamp\(row\.observedAt\)\} KST<\/time>/);
  assert.match(checkpoints, /terminalRows\.map\(row=>row\.observedAt\)/);
  assert.match(checkpoints, /className="checkpoint-schematic-time"/);
  assert.match(checkpoints, /'Observed'/);

  // The remaining card states the band it actually summed.
  assert.match(airportSignals, /function formatRemainingWindow/);
  assert.match(airportSignals, /airportTodayText\.remainingNote\[lang\]\(formatRemainingWindow\(remaining\)\)/);
  // Midnight ends today; rendering it as 00:00 reads like a day starting.
  assert.match(airportSignals, /end === "00:00" \? "24:00" : end/);
  assert.doesNotMatch(`${signals}\n${airportSignals}`, /현재 시간대부터 24:00까지/,
    "the window must be the real band, not a phrase the reader has to resolve");
});

/**
 * The airport page reads 요약 → 다음 → 구성 → 관측.
 *
 *   요약  the current-brief headline block: the longest wait right now, and
 *         the official expected departing passengers for this very hour.
 *   다음  the at-a-glance grid and, directly under it, the official forecast
 *         chart that explains those numbers.
 *   구성  gate, airline and registered-country tabs under one heading,
 *         because they are three views of the same physical departures.
 *   관측  the full checkpoint table, last.
 *
 * The checkpoint table moved to the bottom on 2026-09-04 at the owner's
 * request: they were not reading it there. The summary at the top already
 * names the single longest wait, so the table is reference material a reader
 * opens on purpose, not the lead. Nothing about it was removed — every zone,
 * its observed waiting count and its observation time are still on the page.
 */
test("the airport page reads summary, then next, then composition, then the observation table", async () => {
  const source = await read("../app/airport-live-signals.tsx");
  // Scoped to the DEPARTURE component. The arrival screen reuses the same
  // `airport-forecast` section class, so a whole-file indexOf would measure
  // whichever component happens to be declared first — file order is not
  // what this test is about.
  const signals = source.slice(source.indexOf("export function AirportTodaySummary("));
  assert.ok(signals.length > 0, "the departure summary component must exist");
  const brief = signals.indexOf('<AirportAtAGlance summary={summary} lang={lang} terminal={terminal}');
  const grid = signals.indexOf('className="airport-today-grid"');
  const forecast = signals.indexOf('className="airport-detail-section airport-forecast"');
  const composition = signals.indexOf('className="airport-composition"');
  const tabs = signals.indexOf('className="airport-composition-tabs"');
  const gates = signals.indexOf('className="airport-composition-panel airport-gates"');
  const airlines = signals.indexOf('className="airport-composition-panel airport-airlines"');
  const countries = signals.indexOf('className="airport-composition-panel airport-countries"');
  const checkpoints = signals.indexOf('className="airport-detail-section airport-checkpoints"');
  assert.ok(brief > 0 && grid > 0 && forecast > 0 && composition > 0 && tabs > 0 && gates > 0 && airlines > 0 && countries > 0 && checkpoints > 0);
  assert.ok(brief < forecast, "the summary opens the page");
  // 2026-09-13, owner request: the hourly chart is the day total split by
  // hour, so it belongs directly under the summary carrying that total. It
  // used to sit below `airport-today-grid`, which lives inside a COLLAPSED
  // <details>, so a reader who wanted the hourly shape had to scroll past a
  // closed disclosure to reach it. The grid is reference material below.
  assert.ok(forecast < grid, "the hourly chart splits the day total and follows it directly");
  const terminalMap = signals.indexOf('id="airport-departure-model-slot"');
  const breakdown = signals.indexOf('id="departure-breakdown">{composition}');
  const month = signals.indexOf('id="airport-departure-month-slot"');
  assert.ok(forecast < terminalMap && terminalMap < breakdown && breakdown < month && month < grid,
    "the Korean departure breakdown follows the map and precedes monthly comparisons");
  const otherLanguages = signals.indexOf("{lang!=='ko'&&composition}");
  assert.ok(grid < otherLanguages && otherLanguages < checkpoints, "other languages keep their breakdown after the detail grid");
  assert.ok(composition < tabs && tabs < gates && gates < airlines && airlines < countries,
    "three tab panels sit inside the composition group");
  assert.ok(countries < checkpoints, "the checkpoint table is reference material and comes last");
  assert.match(signals, /style:\s*"short"/,
    "registered-country names must use the Node/Chromium-stable short CLDR form");
  assert.match(signals, /fallback:\s*"code"/,
    "an unsupported region must fall back to its code instead of an invented name");
});

/**
 * The summary must answer "how busy is it right now" with more than a queue.
 * A wait is one number about one checkpoint; a reader standing at 13:50 was
 * otherwise told only about a 07:00 peak. The now-band line states the
 * official expectation for the hour they are in and where it is heading.
 */
test("the airport summary states this hour's expected departing passengers, labelled as official", async () => {
  const brief = await read("../lib/current-brief.ts");
  const signals = await read("../app/live-signals.tsx");
  assert.match(brief, /export function selectAirportNowBand/);
  // Not today, and there is no "now" to report.
  assert.match(brief, /if \(!input\.isToday\) return null;/);
  // A partial day can hide the band that would make a rise or fall wrong.
  assert.match(brief, /const nowBand = input\.forecastCoverage === "COMPLETE" \? input\.nowBand \?\? null : null;/);
  // The last band of the day has no successor to compare against.
  assert.match(brief, /nextExpectedPassengers: next \? next\.expectedPassengers : null/);

  // Owner requested removal of the separate summary; the chart and source helpers remain.
  // AirportTodaySummary moved to airport-live-signals.tsx on 2026-10-11, so the
  // glance block is the whole AirportAtAGlance function, up to its closing
  // brace at column 0.
  const glance = signals.match(/export function AirportAtAGlance[\s\S]*?\n\}\n/)?.[0] ?? "";
  assert.ok(glance.length > 0, "the at-a-glance grid must exist");
  assert.doesNotMatch(glance, /airport-glance-strip|airport-near-term|airport-upcoming-peak/);
  assert.match(glance, /\{flow\}/);
  assert.match(glance, /airport-mtd/);
  assert.match(signals, /\[trendLine, waitLine, restLine\]/);
  // Nothing below the grid restates the cell above it. Scoped to the departure
  // brief builder: the ARRIVAL screen has its own unrelated nowLine, and it has
  // no at-a-glance grid to duplicate.
  const localize = signals.match(/function localizeAirportBrief\([\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(localize.length > 0);
  assert.doesNotMatch(localize, /const nowLine = /,
    "the line that duplicated the grid's first cell must be gone");
});

test("timestamps state what they mean and a forecast band never borrows observation wording", async () => {
  const signals = await read("../app/live-signals.tsx");
  // Foreign presence carries an OBSERVATION time published with delay, so it
  // uses an explicit KST source timestamp; delayed historical data cannot look current.
  assert.match(signals, /kstStamp\(block\.foreignPresence\.referenceAt\)/);
  // The arrival forecast describes a TARGET band and separately labels when
  // the official forecast was collected; neither is called an observation.
  assert.match(signals, /formatKstBand\(band\.targetStartAt, band\.targetEndAt\)/);
  const arrivalBlock = signals.match(/const arrivalNote = \[([\s\S]*?)\n  const events =/)?.[1] ?? "";
  assert.ok(arrivalBlock.length > 0);
  assert.match(arrivalBlock, /"collected"/);
  assert.doesNotMatch(arrivalBlock, /"observed"/, "a forecast must not borrow observation wording");
});

test("applies a user-defined month range to airport and business history", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  // The picker is shared by both histories. The airport history moved into
  // app/airport-view.tsx with the rest of the airport screen on 2026-10-11;
  // the business history stays in the shell.
  const airportView = await read("../app/airport-view.tsx");
  const picker = await read("../app/month-range-picker.tsx");
  const css = await read("../app/globals.css");
  assert.match(picker, /function MonthRangePicker/);
  assert.match(picker, /name="startMonth"/);
  assert.match(picker, /name="endMonth"/);
  assert.match(airportView, /onApply=\{\(nextStart, nextEnd\) =>/);
  assert.match(page, /onApply=\{\(nextStart, nextEnd\) =>/);
  assert.match(picker, /if \(!invalid\) onApply\(start, end\)/);
  assert.match(airportView, /setHistoryPeriod\("custom"\)/);
  assert.match(page, /setPeriod\("custom"\)/);
  assert.match(picker, /const invalid = end < start/);
  assert.match(airportView, /rangeStartRow\.month !== rangeEndRow\.month/);
  assert.match(page, /startRow\.month !== endRow\.month/);
  assert.match(page, /선택 기간 월평균/);
  assert.match(css, /\.month-range/);
  assert.match(css, /overflow-x: auto/);
});

test("keeps developer readiness history out of the public product", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  const airportView = await read("../app/airport-view.tsx");
  const shell = `${page}\n${airportView}`;
  // The flight board, whose fetch this is, moved to airport-live-signals.tsx.
  const airportSignals = await read("../app/airport-live-signals.tsx");
  const matrix = await read("../docs/archive/work-v6.1/data-source-matrix.md");
  assert.doesNotMatch(shell, /LIVE RUNTIME DATA API/);
  assert.doesNotMatch(shell, /현재 직접 호출 0개/);
  assert.match(page, /fetch\("\/api\/beta-signups"/);
  assert.match(airportSignals, /readStoredJson<[^\n]+>\(\s*url, \{ headers: \{ accept: "application\/json" \}, signal: controller\.signal \}\)/);
  assert.doesNotMatch(shell, /fetch\(\s*["']https?:/i);
  assert.match(matrix, /방문 시 직접 호출하는 외부 관광·공항·서울 데이터 API \| \*\*0개\*\*/);
});

/**
 * Accuracy has to be earned prospectively. The screen must not show a scoreboard,
 * and it must not present institutional forecasts as KORETAIL's own track record.
 */
test("publishes no forecast accuracy and explains the absence in plain language", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  const airportView = await read("../app/airport-view.tsx");
  const shell = `${page}\n${airportView}`;
  const plan = await read("../docs/archive/work-v6.1/growth-validation-plan.md");
  assert.match(page, /예측 성적표는 아직 없습니다/);
  assert.match(page, /결과가 나오기 전에 저장해 둔 예측만으로 성적을 계산합니다/);
  assert.match(plan, /OFFICIAL_HISTORICAL.*BACKFILLED.*FORECAST_CAPTURED/s);
  // No scoreboard, and none of the jargon a general reader cannot parse.
  for (const banned of [
    "FORECAST SCOREBOARD", "MAE · LAST 30", "BASELINE BEATEN", "기준모델 우위",
    "FORWARD PREDICTIONS", "FAST VERIFIED", "DEEP VERIFIED", "NOT VERIFIED",
    "TARGET_A", "TARGET_B", "TARGET_C", "TARGET_D",
  ]) assert.doesNotMatch(shell, new RegExp(banned.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `"${banned}" must not ship`);
});

/** Every insights metric must say what it is, what high means, its source, and why to look. */
test("each insights metric ships a plain-language explanation", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  assert.match(page, /function MetricExplainer/);
  for (const label of ["무엇인가요", "높으면", "출처", "왜 보나요"]) {
    assert.match(page, new RegExp(label));
  }
  for (const label of ["What it is", "When it is high", "Source", "Why look at it"]) {
    assert.match(page, new RegExp(label));
  }
  // Used by more than one metric, not a one-off decoration.
  assert.ok((page.match(/<MetricExplainer/g) ?? []).length >= 3, "explanations must cover the insight metrics");
});

/** Old records remain selectable; availability reads, not the picker, are month-bounded. */
test("date navigation keeps KST shortcuts and offers month-bounded stored dates", async () => {
  const signals = await read("../app/live-signals.tsx");
  const route = await read("../app/api/live/summary/route.ts");
  assert.match(signals, /export function DateNavigator/);
  for (const phrase of ["어제", "오늘", "내일", "날짜 선택", "Yesterday", "Tomorrow", "Pick a date"]) {
    assert.match(signals, new RegExp(phrase));
  }
  assert.match(signals, /type="date"/);
  const navigator = signals.slice(signals.indexOf('export function DateNavigator'), signals.indexOf('const storedDateText'));
  assert.doesNotMatch(navigator, /\b(?:min|max)=\{/);
  assert.match(navigator, /\(airportDates \|\| compactDatePicker\) && <StoredAirportDates/);
  assert.match(navigator, /<StoredAirportDates[^>]*showStored=\{airportDates\}/);
  assert.match(navigator, /\{compactDatePicker \? datePicker : null\}<\/StoredAirportDates>/);
  const storedDates = signals.slice(signals.indexOf('function StoredAirportDates'), signals.indexOf('function StoredAirportMonth'));
  assert.match(storedDates, /showStored = true/);
  assert.match(storedDates, /\{open && <>\{children\}\{showStored && <StoredAirportMonth/);
  assert.match(signals, /type="month"/);
  assert.match(signals, /useLiveSummary\(date, pickedMonth\)/);
  assert.match(route, /availabilityPeriod/);
  assert.match(route, /pickerDays = datesBetween\(period.startDate, period.endDate\)/);
  // Shortcuts come from the server's today, never the device clock.
  assert.match(navigator, /const context = summary \?\? navigation/);
  assert.match(navigator, /navigationClock\?\.today \?\? context\.todayKst/);
  assert.doesNotMatch(signals, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/);
  // The API scopes day-bound blocks to the requested service date.
  assert.match(route, /searchParams\.get\("date"\)/);
  assert.match(route, /isValidKstDay\(requestedDateRaw\) \? requestedDateRaw : kstToday/);
  assert.match(route, /dateAvailability/);
  assert.match(signals, /export function DateScopeNote/);
});

/** The flight board must be the official record, not a fixture. */
test("the flight board renders stored official flight rows from its own endpoint", async () => {
  const signals = await read("../app/live-signals.tsx");
  const airportSignals = await read("../app/airport-live-signals.tsx");
  const flightsRoute = await read("../app/api/live/flights/route.ts");
  const summaryRoute = await read("../app/api/live/summary/route.ts");
  assert.match(airportSignals, /export function FlightBoard/);
  assert.match(airportSignals, /readStoredJson<[^\n]+>\(\s*url, \{ headers: \{ accept: "application\/json" \}, signal: controller\.signal \}\)/);
  assert.match(airportSignals, /\/api\/live\/flights/);
  assert.match(await read("../lib/read-stored-json.ts"), /timeoutMs = 15_000/);
  assert.match(flightsRoute, /FROM airport_flights/);
  assert.match(flightsRoute, /flight_number AS flightNumber/);
  assert.match(flightsRoute, /checkin_counter AS checkinCounter/);
  // The board reads far more rows than anything else, so it must never be
  // folded back into the summary every visitor loads.
  assert.doesNotMatch(summaryRoute, /flight_number AS flightNumber/);
  // No hardcoded flight identity anywhere in the client.
  assert.doesNotMatch(`${signals}\n${airportSignals}`, /KE901|OZ102|LJ201|7C1101/);
});

test("persists consented beta interest in D1 without a public list endpoint", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  const route = await read("../app/api/beta-signups/route.ts");
  const schema = await read("../db/schema.ts");
  const hosting = JSON.parse(await read("../.openai/hosting.json"));
  const migration = await read("../drizzle/0000_daffy_tempest.sql");
  assert.match(page, /function BetaSignup/);
  assert.match(page, /signup-consent/);
  assert.match(page, /signup-honeypot/);
  assert.match(route, /export async function POST/);
  assert.match(route, /export async function DELETE/);
  assert.doesNotMatch(route, /export async function GET/);
  assert.match(route, /onConflictDoUpdate/);
  assert.match(schema, /beta_signups/);
  assert.match(migration, /CREATE TABLE `beta_signups`/);
  assert.equal(hosting.d1, "DB");
});

test("keeps the source catalog visible and honest about what each source is", async () => {
  const data = await read("../app/retailpulse-data.ts");
  const audit = await read("../docs/archive/work-v6.1/api-key-audit.md");
  assert.match(data, /INCHEON ARRIVAL HALL STATUS/);
  assert.match(data, /INCHEON AIRPORT FORECAST.*status: "OFFICIAL_FORECAST".*no combined departures/);
  assert.match(data, /T1 \/ T2 separately/);
  assert.match(data, /Same data\.go\.kr project key/);
  assert.match(audit, /프로젝트 서비스키 1개 \+ API별 활용신청 3건/);
});

/** The About page is for a customer, so it must not read like engineering notes. */
test("the About page explains the airport product without developer jargon", async () => {
 const page=await read("../app/retailpulse-app.tsx"),about=await read("../app/site-usage-guide.tsx");
 assert.match(page,/view === "about" && <AirportAboutView/);
 assert.ok(about.includes("이용 안내"));
 for(const jargon of ["modelVersion","featureVersion","predictionHash","recordOrigin","dataCutoff","isAggregate"])assert.doesNotMatch(about,new RegExp(jargon));
 for(const locale of ["ko","en","zh","ja"]){const response=await renderPath(`/${locale}/about`,locale);assert.equal(response.status,200);const html=await response.text();assert.match(html,/site-usage-guide/);assert.match(html,/<h1[^>]*data-heading="page"/);assert.match(html,/ABOUT KORETAIL/);}
});

/**
 * Reader-facing copy stays in plain language.
 *
 * The product used to label whole screens "펄스" / "PULSE" and "인사이트" —
 * loanwords a first-time visitor has to decode before they can read a single
 * number. Screens are named for what they actually hold instead.
 */
test("no loanword jargon is used as reader-facing copy", async () => {
  const page = await read("../app/retailpulse-app.tsx");
  const airportView = await read("../app/airport-view.tsx");
  const monthRangePicker = await read("../app/month-range-picker.tsx");
  const live = await read("../app/live-signals.tsx");
  const airportSignals = await read("../app/airport-live-signals.tsx");
  const seo = await read("../app/seo-config.ts");
  // Only quoted copy is checked. Internal identifiers such as RetailPulseProps
  // are technical names the brand decision deliberately leaves in place.
  const copy = [page, airportView, monthRangePicker, live, airportSignals, seo]
    .flatMap((source) => source.match(/"[^"\n]*"/g) ?? [])
    .join("\n");
  for (const jargon of [
    "펄스", "PULSE", "Pulse",
    "인사이트", "インサイト", "洞察",
    "시그널", "메트릭", "스코어", "인덱스", "대시보드",
  ]) {
    assert.doesNotMatch(copy, new RegExp(jargon), `"${jargon}" must not appear in reader-facing copy`);
  }
  // The screen it replaced is still reachable and named plainly.
  for (const label of ['forecast: "기록"', 'forecast: "Records"', 'forecast: "记录"', 'forecast: "記録"']) {
    assert.ok(page.includes(label), `${label} should name the records screen`);
  }
});

/** Styles for deleted components must not linger as dead payload. */
test("no stylesheet rules survive for components that no longer exist", async () => {
  const css = await read("../app/globals.css");
  for (const dead of [
    ".pulse-panel", ".pulse-line", ".pulse-meta", ".airport-pulse", ".business-pulse",
    ".share-pulse", ".demo-label", ".day-switch", ".compact-ranking", ".quick-actions",
    ".feature-discovery", ".forecast-lab", ".verification-counts", ".confidence-strip",
    ".decision-grid", ".target-registry", ".airline-intelligence",
  ]) {
    assert.doesNotMatch(css, new RegExp(dead.replace(".", "\\.")), `${dead} styles a component that was removed`);
  }
});

/**
 * Korean must be allowed to break only at word boundaries.
 *
 * `word-break: normal` — the CSS initial value, and what all but two rules in
 * this stylesheet were using — lets WebKit break between two Hangul syllables,
 * which is how "약간 붐빔" came to be photographed as "약간 붐" / "빔" on an
 * iPhone. Chromium does not do this, so no Playwright test in this repository
 * can catch its loss; that is precisely why the declaration is pinned here.
 *
 * The pairing is not decoration. `keep-all` alone raises an element's
 * min-content width from one syllable to one whole word, which can widen a
 * grid or flex column and move a layout. `overflow-wrap: anywhere` is the one
 * value that both rescues a word too long for its line AND keeps min-content
 * measured at a single character, so nothing grows. `break-word` does not
 * participate in min-content and would not hold this together.
 */
test("Korean breaks at word boundaries, and the rule that allows it cannot be dropped", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /^body \{ word-break: keep-all; overflow-wrap: anywhere; \}$/m,
    "the root rule must set BOTH: keep-all for correct Korean breaks, anywhere so min-content does not grow");

  // It has to be inherited from the root. Setting it on a handful of rules is
  // what the product did before, and it left ~118 of ~120 rules breaking words.
  const rootIndex = css.indexOf("body { word-break: keep-all");
  const bodyBase = css.indexOf("body { margin: 0;");
  assert.ok(rootIndex > bodyBase && bodyBase !== -1,
    "the rule belongs with the other root declarations, not buried in a component block");

  // No later rule may reintroduce character-level breaking for Korean.
  const offenders = [...css.matchAll(/^(?!body )([^\n{]+)\{([^}]*word-break:\s*break-all[^}]*)\}/gm)]
    .map((match) => match[1].trim());
  assert.deepEqual(offenders, [],
    `word-break: break-all splits Korean words; found on: ${offenders.join(", ")}`);
});

/**
 * Static assets outside /assets/ must carry a Cache-Control rule.
 *
 * vinext generates a `_headers` covering /assets/* and skips generation when
 * one already exists, so `public/_headers` is the supported way to add rules —
 * and until it existed, everything else the Worker serves as an asset fell
 * back to Cloudflare's default for Workers assets, which revalidates on every
 * visit. That is a round trip per font and per icon, on every page view.
 *
 * The distinction the file encodes is the important part. /assets/* is
 * content-hashed, so a byte change is a name change and `immutable` is safe
 * there. /fonts/* is NOT: the Korean shell face is a subset generated from the
 * product's own copy, so adding a word to the UI changes the file while its
 * name stays the same. An immutable year would leave returning readers with
 * tofu. This test fails if anyone ever promotes fonts to immutable.
 */
test("fonts are cached but never immutable, and hashed assets are", async () => {
  const headers = await readFile(new URL("../public/_headers", import.meta.url), "utf8");

  const ruleFor = (path) => {
    const lines = headers.split("\n");
    const at = lines.findIndex((line) => line.trim() === path);
    assert.ok(at >= 0, `no rule for ${path}`);
    return lines[at + 1]?.trim() ?? "";
  };

  assert.match(ruleFor("/assets/*"), /^Cache-Control: public, max-age=31536000, immutable$/,
    "content-hashed build output should stay immutable");

  const fonts = ruleFor("/fonts/*");
  assert.match(fonts, /^Cache-Control: public, max-age=\d+/, "fonts must carry a Cache-Control");
  assert.doesNotMatch(fonts, /immutable/,
    "the shell font is a subset regenerated from product copy under a STABLE name; immutable would serve tofu to returning readers until the max-age expired");
  const maxAge = Number(/max-age=(\d+)/.exec(fonts)?.[1] ?? 0);
  assert.ok(maxAge >= 86_400, "a font revalidated more often than daily gives most of the win back");
  assert.ok(maxAge <= 2_592_000, "a stale face should not outlive a month");

  // Every file actually shipped in public/fonts must be covered by that rule.
  const { readdir } = await import("node:fs/promises");
  // `/fonts/*` is a splat, so it also covers the Pretendard slices in /fonts/pretendard/.
  const shipped = (await readdir(new URL("../public/fonts", import.meta.url), { recursive: true })).filter((name) => !/^pretendard$/.test(name));
  assert.ok(shipped.every((name) => name.endsWith(".woff2")),
    `public/fonts holds a file the /fonts/* rule was not written for: ${shipped.join(", ")}`);
});

test("search icons and publisher identity use the single Kori logo in rendered HTML", async () => {
  const origin = process.env.NEXT_PUBLIC_SITE_ORIGIN ?? "http://localhost:3000";
  const html = await (await renderPath("/ko","ko")).text();
  const head = html.split("</head>")[0];
  assert.match(head, /<link[^>]+rel="icon"[^>]+href="(?:https?:\/\/[^/"]+)?\/icon-192-20261216\.png"/);
  const data = Array.from(html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g), m=>JSON.parse(m[1]));
  const site = data.find(entry=>entry["@type"] === "WebSite");
  const url = origin + "/icon-512-20261216.png";
  assert.equal(site.image, origin + "/og-kori-20261222.png");
  assert.deepEqual(site.publisher.logo, {"@type":"ImageObject",url,width:512,height:512});
  assert.equal(site.publisher.name, "KORETAIL");
  assert.equal(site.publisher.alternateName, "코리테일");
});

for (const locale of ["ko", "en", "zh", "ja"]) {
  test(`travel records ${locale} share the approved card and keep private-record indexing disabled`, async () => {
    const response = await renderPath(`/${locale}/travel-records`, locale === "zh" ? "zh-CN" : locale);
    assert.equal(response.status, 200);
    const head = (await response.text()).split("</head>")[0];
    const meta = (key) => {
      const tag = (head.match(/<meta\b[^>]*>/g) ?? []).find((item) => item.includes(`property="${key}"`) || item.includes(`name="${key}"`));
      assert.ok(tag, key);
      return tag.match(/content="([^"]*)"/)?.[1] ?? "";
    };
    assert.match(meta("robots"), /noindex/);
    assert.ok(meta("description").length > 5);
    assert.equal(meta("og:title"), "KORETAIL");
    assert.equal(meta("twitter:title"), "KORETAIL");
    assert.equal(meta("og:description"), "인천공항 시간대별 예상 여객과 출발편 집중시간, 국가별 여객 흐름, 주요 휴일과 도착국 면세한도를 확인하세요. 날짜·터미널별로 비교하며 공식 출처와 자료 기준일을 함께 봅니다.");
    assert.equal(meta("twitter:description"), meta("og:description"));
    for (const key of ["og:image", "twitter:image"]) {
      const url = new URL(meta(key));
      assert.equal(url.origin, process.env.NEXT_PUBLIC_SITE_ORIGIN ?? "http://localhost:3000");
      assert.equal(url.pathname, "/og-kori-20261222.png");
    }
  });
}

// What a crawler that runs no JavaScript reads. Before the first data request
// settles the server HTML must say "checking", never "no data" or "0".
test("server HTML never claims missing data or zero events before data loads", async () => {
  const body = async (path, language = "ko") => {
    const response = await renderPath(path, language);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    return html.slice(html.indexOf("<body")).replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!-- -->/g, "");
  };
  const home = await body("/ko");
  // The requested briefing replaces duplicated passenger and flight-comparison tiles.
  // Both the briefing and retained tiles must remain honest while data is loading.
  for (const id of ["glance-key-wait", "glance-key-upcoming", "glance-key-growth", "glance-future-zones"]) {
    const tile = home.match(new RegExp(`data-testid="${id}"[\\s\\S]*?</(a|article)>`))?.[0] ?? "";
    assert.ok(tile, id);
    assert.doesNotMatch(tile, /확인 가능한 자료(가)? 없/, `${id} must not tell crawlers it has no verified data`);
  }
  assert.doesNotMatch(home, /data-testid="glance-future-countries"/, "no growth card without comparable rows");
  assert.match(home, /자료 확인 중/);
  assert.doesNotMatch(home, /class="glance-status"/, "no separate status line while the glance is settling");
  assert.doesNotMatch(home, /국가 전체 보기 \(0\)/, "no false zero country count");
  // Stop at the next briefing topic, not the first nested metric/comparison div.
  const comparison = home.match(/class="focus-report-lines"[\s\S]*?(?=<\/section>)/)?.[0] ?? "";
  assert.match(comparison,/출국 확인 중/);
  assert.match(comparison,/환승 확인 중/);
  assert.match(comparison,/단순합계 확인 중/);
  assert.match(comparison,/<b class="focus-passenger-total focus-metric-total">\s*확인 중<\/b>/);
  assert.match(comparison,/<p class="focus-metric-label">출발 예정편<\/p><p><b class="focus-metric-total">확인 중<\/b>/);
  assert.doesNotMatch(home,/data-testid="glance-key-passengers"|data-testid="glance-day-comparison"/,"no duplicated passenger or flight summary");
  assert.ok(comparison);
  assert.doesNotMatch(comparison, /비교 불가/, "no 'comparison unavailable' before the data is known");
  const en = await body("/en", "en");
  assert.doesNotMatch(en.match(/data-testid="glance-key-wait"[\s\S]*?<\/a>/)?.[0] ?? "", /No verified data/);
  const retired=await renderPath("/ko/where-to");
  assert.equal(retired.status,308);
  assert.equal(new URL(retired.headers.get("location"),"http://localhost").pathname,"/ko");
});

test("the airport glance URL names the home as its canonical", async () => {
  for (const [path, language] of [["/ko/airport-glance", "ko"], ["/en/airport-glance", "en"]]) {
    const response = await renderPath(path, language);
    assert.equal(response.status, 200, path);
    const head = (await response.text()).split("</head>")[0];
    const canonical = [...head.matchAll(/<link[^>]+rel="canonical"[^>]*>/g)].map((match) => match[0].match(/href="([^"]+)"/)?.[1]);
    assert.equal(canonical.length, 1, path);
    assert.equal(new URL(canonical[0]).pathname, `/${language}`, path);
  }
});

// The glance routes pass the glance in from their server pages, so their head carries its
// stylesheet and script (styled from the first paint, nothing discarded at hydration).
// Seoul pages, which never open on the glance, pay for neither.
test("only the glance routes put the glance assets in the head", async () => {
  const glanceAssets = async (path) => {
    const response = await renderPath(path);
    assert.equal(response.status, 200, path);
    const head = (await response.text()).split("</head>")[0];
    return [...head.matchAll(/<link\b[^>]*>/g)].map((match) => match[0]).filter((link) => /\/airport-glance-preview-[^"]*\.(css|js)"/.test(link));
  };
  for (const path of ["/ko", "/ko/airport-glance"]) {
    const links = await glanceAssets(path);
    assert.ok(links.some((link) => /rel="stylesheet"/.test(link) && /\.css"/.test(link)), `${path} links the glance stylesheet`);
    assert.ok(links.some((link) => /rel="modulepreload"/.test(link) && /\.js"/.test(link)), `${path} preloads the glance script`);
  }
  for (const path of ["/ko/more", "/ko/about"]) assert.deepEqual(await glanceAssets(path), [], path);
});

test("the glance reads prepared monthly totals without preloading the airline registry", async () => {
  for (const path of ["/ko", "/ko/airport-glance"]) {
    const response = await renderPath(path);
    assert.equal(response.status, 200, path);
    const head = (await response.text()).split("</head>")[0];
    const scripts = [...head.matchAll(/<link\b[^>]*>/g)]
      .filter(([tag]) => tag.includes('rel="modulepreload"'))
      .map(([tag]) => tag.match(/\bhref="(\/assets\/[^"]+\.js)"/)?.[1])
      .filter(Boolean);
    assert.ok(scripts.length > 0, path);
    for (const src of new Set(scripts)) {
      const script = await read('../dist/client' + src);
      assert.ok(!script.includes("OpenFlights airline database"), path + " preloads the airline registry in " + src);
    }
  }
});

// Every script and stylesheet the head asks for must exist in the build. A CSS-only module
// imported from two places once became an empty chunk that the bundler never wrote to
// dist/ while every page still modulepreloaded it: one failed request on each visit.
test("every asset the rendered head links exists in the client build", async () => {
  for (const path of ["/ko", "/en", "/ko/airport", "/ko/airport-glance", "/ko/airport-countries", "/ko/airport-prepare", "/ko/business", "/ko/more", "/ko/about", "/ko/travel-records", "/ko/airport-news"]) {
    const response = await renderPath(path);
    assert.equal(response.status, 200, path);
    const head = (await response.text()).split("</head>")[0];
    const assets = [...head.matchAll(/<link\b[^>]*\bhref="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
    assert.ok(assets.length > 0, `${path} links its built assets`);
    for (const asset of new Set(assets)) {
      const file = await stat(new URL(`../dist/client${asset}`, import.meta.url)).catch(() => null);
      assert.ok(file?.isFile() && file.size > 0, `${path} links ${asset}, which the build did not write`);
    }
  }
});

test('airport home and its alias render the original dashboard in the initial HTML',async()=>{
 for(const path of ['/ko','/ko/airport-glance']){
  const response=await renderPath(path,'ko',async()=>new Response(null,{status:503}));
  assert.equal(response.status,200,path);
  const html=(await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/g,'');
  assert.ok(html.includes('기준일과 계산 내역'),path);
  assert.ok(!html.includes('출근 후 30초 확인'),path);
  assert.equal(html.match(/class="kt-hero-comparison"/g)?.length,1,path);
  assert.match(html,/class="focus-core-metric/,path);
  assert.doesNotMatch(html,/airport-travel-overview|공항 전체 최근 자료/,path);
  assert.doesNotMatch(html,/href="\/ko\/airport-guides\/(?:departure-wait|monthly-passengers)"/,path);
 }
});

test('Korean travel guides include canonical metadata, one H1 and FAQ answers without JavaScript',async()=>{
 for(const [slug,title,body] of [
   ['departure-wait','인천공항 출국장 대기 가이드','보안검색'],
   ['monthly-passengers','월별 인천공항 여객 통계','3,331,043명'],
 ]){
  const response=await renderPath('/ko/airport-guides/'+slug);
  assert.equal(response.status,200,slug);
  const html=(await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
  assert.equal((html.match(/<h1\b/g)??[]).length,1);
  assert.ok(html.includes(title)&&html.includes(body)&&html.includes('자주 하는 질문'));
  const head=html.split('</head>')[0];
  const meta=key=>[...head.matchAll(/<meta\b[^>]*>/g)]
    .filter(([tag])=>tag.includes('property="'+key+'"')||tag.includes('name="'+key+'"'))
    .map(([tag])=>tag.match(/content="([^"]*)"/)?.[1]);
  const origin=process.env.NEXT_PUBLIC_SITE_ORIGIN??'http://localhost:3000';
  const canonical=origin+'/ko/airport-guides/'+slug;
  assert.deepEqual([...head.matchAll(/<link[^>]+rel="canonical"[^>]*>/g)].map(([tag])=>tag.match(/href="([^"]+)"/)?.[1]),[canonical]);
  assert.doesNotMatch(head,/hreflang=/i,'these guides only exist in Korean');
  assert.deepEqual(meta('og:url'),[canonical]);
  assert.deepEqual(meta('og:locale'),['ko_KR']);
  assert.deepEqual(meta('og:site_name'),['코리테일 KORETAIL']);
  assert.deepEqual(meta('twitter:card'),['summary']);
  assert.ok(meta('description')[0]);
  for(const network of ['og','twitter']){
   assert.deepEqual(meta(network+':title'),[title+' | KORETAIL']);
   assert.deepEqual(meta(network+':description'),meta('description'));
   assert.deepEqual(meta(network+':image'),[origin+'/og-kori-20261222.png']);
  }
 }
 assert.equal((await renderPath('/en/airport-guides/departure-wait','en')).status,404);
});

test("intro, home and about identify one site and its publisher, separate from the airport", async () => {
  const origin = process.env.NEXT_PUBLIC_SITE_ORIGIN ?? "http://localhost:3000";
  const guide = await readFile(new URL("../public/service-guide.html", import.meta.url), "utf8");
  const data = html => Array.from(html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g), m=>JSON.parse(m[1]));
  const [intro] = data(guide);
  assert.equal(intro.mainEntity["@id"], intro.isPartOf["@id"]);
  assert.equal(intro.publisher["@id"], intro.isPartOf.publisher["@id"]);
  assert.match(guide, /href="\/ko\/airport"/);
  for (const path of ["/ko", "/ko/about", "/en/about"]) {
    const html = await (await renderPath(path, path.slice(1,3))).text();
    const records = data(html).flat();
    const site = records.find(record=>record["@type"] === "WebSite");
    const page = records.find(record=>record["@type"] === "WebPage");
    assert.equal(site["@id"], origin + "/#website");
    assert.equal(site.publisher["@id"], origin + "/#publisher");
    assert.equal(page.publisher["@id"], site.publisher["@id"]);
    assert.equal(page.isPartOf["@id"], site["@id"]);
    assert.equal(site.name, intro.isPartOf.name);
    assert.equal(site.publisher.name, intro.isPartOf.publisher.name);
    assert.equal(site.publisher.alternateName, intro.isPartOf.publisher.alternateName);
    assert.equal(new URL(site.publisher.logo.url).pathname, new URL(intro.isPartOf.publisher.logo.url).pathname);
    assert.deepEqual(site.about, intro.isPartOf.about);
    assert.equal(site.about.iataCode, "ICN");
    const visible = html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
    if (path.endsWith("/about")) {
      assert.equal(page.mainEntity["@id"],site["@id"]);
      assert.match(visible,/ICN/);
      assert.match(visible,/코리테일/);
    }
    if (path === "/ko/about") {
      for (const slug of ["departure-wait","monthly-passengers"]) {
        assert.ok(visible.includes('href="/ko/airport-guides/'+slug+'"'));
      }
      assert.match(visible,/더 이상 제공하지 않습니다/);
    }
    if (path.startsWith("/ko")) {
      const expected = path === "/ko" ? ["/service-guide","/ko/about","/ko/airport"]
        : ["/service-guide","/ko","/ko/airport","/ko/airport-guides/departure-wait","/ko/airport-guides/monthly-passengers"];
      assert.deepEqual(page.relatedLink, expected.map(target=>origin+target));
      for (const target of expected) {
        if (target !== "/service-guide") assert.ok(visible.includes('href="'+target+'"'),target);
      }
      const guideLink = origin.startsWith("https://") ? "/service-guide" : "/service-guide.html";
      assert.ok(visible.includes('href="' + guideLink + '"'));
      if (guideLink === "/service-guide") assert.doesNotMatch(visible, /href="\/service-guide\.html"/);
    }
  }
});
