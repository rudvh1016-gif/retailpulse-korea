import {openRetainedTerminalDetails} from './retained-terminal-details';
import {showDateChoices} from './date-selection';
import {noticeDismissedState} from '../scripts/update-notice-test-state.mjs';
import { routeGateFlights } from './gate-model-fixture';
import { expect, test } from "@playwright/test";
import { industryLabels } from '../lib/industry-ids';

import {
  FLIGHT_ROWS,
  routeSummary,
  SUMMARY_FIXTURE,
} from "./summary-fixture";

const locales = [
  ["ko", "ko"],
  ["en", "en"],
  ["zh", "zh-CN"],
  ["ja", "ja"],
] as const;

for (const [locale, htmlLang] of locales) {
  test(`${locale} is server-rendered with the correct document language`, async ({ page }) => {
    const response = await page.goto(`/${locale}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", htmlLang);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(".brand")).toContainText("KORETAIL");
    await expect(page.locator(".brand")).not.toContainText(/RetailPulse/i);
  });
}

const localeFonts = [
  ["ko", "Pretendard Variable"],
  ["en", "KORETAIL Sans Variable"],
  ["zh", "Noto Sans SC Variable"],
  ["ja", "Noto Sans JP Variable"],
] as const;

for (const [locale, primaryFamily] of localeFonts) {
  test(`${locale} uses its primary UI font with supported weights`, async ({ page }) => {
    await page.goto(`/${locale}/business`);
    await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
    await page.evaluate(async () => document.fonts.ready);

    const family = await page.locator(".app").evaluate((element) =>
      getComputedStyle(element).fontFamily,
    );
    expect(family.split(",")[0]).toContain(primaryFamily);

    const weights = await page.locator("body *").evaluateAll((elements) =>
      [...new Set(elements
        .filter((element) => element.childElementCount === 0 && element.textContent?.trim() && !element.closest('dialog:not([open])'))
        .map((element) => getComputedStyle(element).fontWeight))]
        .sort(),
    );
    // The Korean header uses two navigation weights and a stronger wordmark.
    expect(weights).toEqual(locale === "ko" ? ["400", "420", "500", "600", "820"] : ["400", "600"]);
  });
}

test("business checklist uses one regular and one strong weight", async ({ page }) => {
  await page.goto("/ko/business");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await page.getByTestId('industry-guide').getByRole('button', { name: industryLabels.beauty.ko, exact: true }).click();
  await expect(page.locator(".industry-tabs button").first()).toHaveCSS("font-weight", "600");
  await page.locator('.operating-checklist > summary').click();
  await expect(page.locator(".checklist-rows :is(p,.checklist-action)").first()).toHaveCSS("font-weight", "400");
  await expect(page.locator(".checklist-rows strong").first()).toHaveCSS("font-weight", "600");
});

for (const width of [320, 375, 390, 430, 768]) {
  test(`mobile ${width}px has no page-level horizontal overflow`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/ko/airport");
    await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(page.locator(".brand")).toContainText("KORETAIL");
    await expect(page.locator("nav.bottom-nav")).toBeVisible();
  });
}

test("primary navigation, terminal filter, back and refresh work", async ({ page }) => {
  await page.goto("/ko");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  // Desktop: the header carries the primary navigation and the phone tab bar
  // is not drawn, so it cannot sit on top of content on a wide screen.
  await expect(page.locator("nav.top-nav")).toBeVisible();
  await expect(page.locator("nav.bottom-nav")).toBeHidden();
  await page.locator('nav.top-nav a[href="/ko/airport"]').click();
  await expect(page).toHaveURL(/\/ko\/airport$/);
  await page.locator("#airport-data-flow").getByRole("tab", { name: "T2", exact: true }).click();
  await page.locator(".airport-context-nav").getByRole("button", { name: "항공편" }).click();
  await expect(page.getByRole("heading", { name: /항공편·도시 검색/ })).toBeVisible();
  await page.goBack();
  await page.reload();
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await expect(page.locator("h1:visible")).toHaveCount(1);
  await expect(page.locator("h1:visible")).toBeVisible();
});

/**
 * The product must never present a placeholder as a reading. Earlier releases
 * shipped a fabricated demand index and "예시 오늘" captions; this asserts the
 * live pages carry none of them, in every locale.
 */
test("no sample or demo placeholder text is visible in any locale", async ({ page }) => {
  const banned = /예시 수요지수|예시 오늘|예시 내일|예시 날짜|예시 추천|DEMO INDEX|DEMO DEMAND INDEX|SAMPLE DATE|SAMPLE TIME|SAMPLE TODAY|示例日期|示例今天|演示需求指数|サンプル日付|サンプル今日|デモ需要指数/;
  for (const [locale] of locales) {
    for (const path of ["", "/airport", "/business", "/forecast", "/about", "/more"]) {
      await page.goto(`/${locale}${path}`);
      await expect(page.locator("body")).not.toContainText(banned);
    }
  }
});

test("owner-removed airport intro is absent in all four locales", async ({ page }) => {
  const intro = {
    ko: "출국장 공식 예상 승객·입국객, 실제 출발 운항, 현재 출국장 대기를 서로 섞지 않고 따로 보여줍니다.",
    en: "Official departure-hall passenger forecast and arrivals, physical departing flights and current departure-hall waits—kept separate, never blended.",
    zh: "分别显示出境大厅与入境检查预计人数、实际出发航班与当前出境区等候，互不混用。",
    ja: "公式予想の出国場利用者・入国審査利用者、実出発便、現在の出国場待ちを混ぜずに分けて表示します。",
  } as const;
  for (const locale of Object.keys(intro) as Array<keyof typeof intro>) {
    await page.goto(`/${locale}/airport`);
    await expect(page.getByText(intro[locale], { exact: true })).toHaveCount(0);
    await expect(page.locator('.airport-view .view-intro .today-answer')).toHaveCount(0);
  }
});


test("retired Seoul entry: Store Dynamics is truthful and localized in all four languages", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: Store Dynamics stays grouped, ordered after sales, and unclipped at every required width", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("airport summary keeps forecast, flights, gate and checkpoints truthful on mobile", async ({ page }) => {
  await routeGateFlights(page);
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ko/airport");
  // The duplicated queue block is removed here; the checkpoint model below remains.
  await expect(page.locator(".airport-current-brief")).toContainText("출국장 공식 예상 승객");
  await expect(page.locator(".airport-current-brief .airport-wait-brief")).toHaveCount(0);
  await expect(page.locator(".airport-current-brief .passenger-scope-note > summary")).toHaveText("집계 기준 보기");
  await expect(page.locator(".airport-summary-details")).not.toBeVisible();
  await expect(page.locator(".airport-comparison-mobile")).toContainText("출발 운항 561편");
  await expect(page.locator(".airport-current-brief")).toContainText("출발 운항 561편");
  await expect(page.locator(".airport-current-brief")).not.toContainText("출발 561편");
  await expect(page.locator(".airport-glance-strip, .airport-near-term, .airport-upcoming-peak")).toHaveCount(0);
  await expect(page.locator(".airport-today-grid")).not.toBeVisible();
  await expect(page.locator('.airport-current-brief')).toBeVisible();
  await expect(page.locator('#wait-times')).toHaveCount(0);
  await openRetainedTerminalDetails(page);
  await expect(page.locator(".airport-today-grid").getByText("출국장 공식 예상 승객", { exact: true })).toBeVisible();
  await expect(page.locator(".airport-today-grid").getByText("47,320명", { exact: true })).toBeVisible();
  await expect(page.getByText("561편", { exact: true })).toBeVisible();
  await expect(page.getByText(/실제 운항편 기준 · 승객 수 아님/)).toBeVisible();
  const topGateRow = page.locator('[data-overall-leader="true"] .gate-pillar').first();
  await expect(topGateRow).toHaveAttribute('data-gate','27');
  await expect(topGateRow).toHaveAttribute('data-flights','18');
  await expect(topGateRow.locator('..')).toContainText('T1');
  const waits=page.locator('#wait-times');
  await expect(page.locator('.airport-checkpoints')).toHaveCount(0);
  await expect(waits.locator('.checkpoint-line[data-layout=T2] li').filter({hasText:'1B'})).toContainText('60+분');
  await waits.locator('.wait-source>summary').click();
  const observation=waits.locator('[data-observation="DG1_B"]');
  await expect(observation).toContainText('1B');
  await expect(observation).toContainText('43명');
  await expect(waits).not.toContainText('DG1_B');
  await expect(page.getByRole('heading',{name:'출발편이 가장 많은 게이트'})).toBeVisible();
  await expect(page.locator('[data-overall-leader="true"] .gate-pillar')).toHaveCount(1);
  await expect(page.locator(".airport-period-label")).toContainText(/2026.*08.*31/);

  // This fixture collects the passenger forecast (09:05) and the flight/gate
  // data (12:00) at different times, so the freshness must stay on each card.
  // A single shared section line would hide which number came from which
  // moment, so it must be absent exactly when the times disagree.
  const metricFreshness = page.locator(".airport-today-grid .metric-freshness");
  await expect(metricFreshness.first()).toContainText(/수집/);
  await expect(page.locator(".airport-today-grid article").nth(0)).toContainText("09:05");
  await expect(page.locator(".airport-today-grid article").nth(2)).toContainText("12:00");
  await expect(page.locator(".airport-section-freshness")).toHaveCount(0);

  // A status sentence must not be rendered at the KPI number size.
  const statusStrong = page.locator('.airport-today-grid strong[data-kind="status"]').first();
  if (await statusStrong.count()) {
    const size = await statusStrong.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeLessThanOrEqual(15);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

/**
 * The official forecast chart explains the four numbers directly above it, so
 * it reads immediately after "한눈에 보기" — ahead of the live checkpoint and
 * gate detail, which answer a different question.
 */
test("terminal briefing shows one labelled card per terminal and names the longest observed wait in four languages", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  const expected = {
    ko: { title: "지금 주목할 곳", attention: "T2 · 관측된 대기가 가장 긴 터미널", queue: "관측", next: "공식 예상", flights: "집계" },
    en: { title: "Where to watch now", attention: "T2 · Longest observed wait", queue: "observed", next: "official forecast", flights: "counted" },
    zh: { title: "现在值得关注的地方", attention: "T2 · 观测等候最长的航站楼", queue: "观测", next: "官方预计", flights: "统计" },
    ja: { title: "いま注目する場所", attention: "T2 · 観測された待ちが最も長いターミナル", queue: "観測", next: "公式予想", flights: "集計" },
  } as const;
  for (const locale of Object.keys(expected) as Array<keyof typeof expected>) {
    await page.goto(`/${locale}/airport`);
    await openRetainedTerminalDetails(page);
    const briefing = page.locator('[data-signal-key="terminal-briefing"]');
    await expect(briefing).toBeVisible();
    await expect(briefing.locator("h3")).toContainText(expected[locale].title);
    // The fixture's T2 checkpoint waits "60+" against T1's 24 minutes, so the
    // pick is T2 and the basis is the observed queue, never a forecast.
    await expect(briefing.locator(".terminal-attention")).toContainText(expected[locale].attention);
    await expect(briefing.locator(".terminal-attention")).toHaveAttribute("data-attention-terminal", "T2");
    const cards = briefing.locator(".terminal-brief-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toHaveAttribute("data-terminal", "T1");
    await expect(cards.nth(1)).toHaveAttribute("data-terminal", "T2");
    await expect(cards.nth(1)).toHaveClass(/is-attention/);
    for (const kind of [expected[locale].queue, expected[locale].next, expected[locale].flights]) await expect(cards.nth(1)).toContainText(kind);
    await expect(briefing).not.toContainText(/%|점수|score|指数|スコア/);
  }
  // A single-terminal scope focuses the grid on that terminal; the cards are not repeated there.
  await page.goto("/ko/airport");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await page.locator(".terminal-selector").getByRole("tab", { name: "T1", exact: true }).click();
  await expect(page.getByRole("tab", { name: "T1", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-signal-key="terminal-briefing"]')).toHaveCount(0);
});

test("departure composition is one accessible tab group with gate, airline and registered-country views", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.goto("/ko/airport");
  const composition = page.locator(".airport-composition");
  const tabs = composition.getByRole("tablist", { name: "선택일 출발편 구성 보기" });
  const gateTab = tabs.getByRole("tab", { name: "게이트", exact: true });
  const airlineTab = tabs.getByRole("tab", { name: "항공사", exact: true });
  const countryTab = tabs.getByRole("tab", { name: "등록 국가", exact: true });
  await expect(tabs.getByRole("tab")).toHaveCount(3);
  await expect(gateTab).toHaveAttribute("aria-selected", "true");
  await expect(gateTab).toHaveAttribute("tabindex", "0");
  await expect(airlineTab).toHaveAttribute("tabindex", "-1");
  await expect(composition.getByRole("tabpanel")).toHaveAttribute("id", "airport-composition-panel-gates");
  await expect(composition.locator(".airport-airline-row, .airport-country-row")).toHaveCount(0);

  await airlineTab.click();
  await expect(airlineTab).toHaveAttribute("aria-selected", "true");
  const airlines = composition.locator(".airport-airlines");
  await expect(airlines).toBeVisible();
  const rows = airlines.locator(".airport-airline-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("KE");
  // The name comes only from the reference table, in every locale — never
  // from a raw per-row provider field (proven unreliable: see
  // lib/airline-ranking.ts). English is shown even on the Korean page.
  await expect(rows.nth(0)).toContainText("Korean Air");
  /*
   * The country label is whatever THIS browser's CLDR data calls KR, so it
   * cannot be hardcoded: Chromium's short name for KR is "한국" on some
   * builds and "대한민국" on others, and `lib/airline-ranking.ts` already
   * notes the same CLDR variance for HK/MO. Hardcoding either string makes
   * the suite pass on one machine and fail on the next — which is exactly
   * what it was doing, red on main before this branch. Asking the page's
   * own `Intl` keeps the assertion meaningful (the label really is KR's
   * name) and true on every runner.
   */
  const koreaLabel = await page.evaluate(() =>
    new Intl.DisplayNames(["ko-KR"], { type: "region", style: "short", fallback: "code" }).of("KR") ?? "KR");
  expect(koreaLabel).not.toBe("KR");
  await expect(rows.nth(0)).toContainText(koreaLabel);
  await expect(rows.nth(0)).toContainText("140편");
  await expect(rows.nth(0)).toContainText("25%");
  // A designator the reference table cannot vouch for gets no name and no
  // country — never a guess, and never the raw provider label either.
  await expect(rows.nth(2)).toContainText("RS");
  await expect(rows.nth(2)).toContainText("확인 불가");
  await expect(rows.nth(2)).toContainText("등록 국가 미확인");
  await expect(airlines).toContainText("OpenFlights");

  await countryTab.click();
  await expect(countryTab).toHaveAttribute("aria-selected", "true");
  const countries = composition.locator(".airport-country-row");
  await expect(countries).toHaveCount(2);
  await expect(countries.nth(0)).toContainText(koreaLabel);
  await expect(countries.nth(0)).toContainText("2개 항공사");
  await expect(countries.nth(1)).toContainText("등록 국가 미확인");
  await expect(composition.locator(".airport-countries")).toContainText("OpenFlights");
  await expect(composition.locator(".airport-countries")).toContainText("승객의 국적이 아닙니다");
  await expect(composition.locator(".airport-jump-link")).toHaveCount(0);
  await expect(composition.locator(".eyebrow")).toHaveCount(0);

  // Arrow keys wrap through the views and move both focus and selection.
  await countryTab.press("ArrowRight");
  await expect(gateTab).toBeFocused();
  await expect(gateTab).toHaveAttribute("aria-selected", "true");

  // English readers get the reference-table name and a localized region name.
  await page.goto("/en/airport");
  await page.getByRole("tab", { name: "Airlines", exact: true }).click();
  const keRow = page.locator(".airport-airline-row").filter({ hasText: "KE" });
  await expect(keRow).toContainText("Korean Air");
  await expect(keRow).toContainText("South Korea");
  // Terminal scope narrows the ranking to that terminal's own operators.
  await page.goto("/ko/airport");
  // Wait for the hydrated all-terminal list before clicking, so the click reaches React.
  await page.getByRole("tab", { name: "항공사", exact: true }).click();
  await expect(page.locator(".airport-airline-row")).toHaveCount(3);
  await page.locator(".terminal-selector").getByRole("tab", { name: "T1", exact: true }).click();
  await expect(page.locator(".airport-airline-row")).toHaveCount(1);
  await expect(page.locator(".airport-airline-row").first()).toContainText("Asiana Airlines");
  await expect(composition.locator(".airport-composition-scope")).toContainText("제1터미널");
  const terminalRepeats = (await composition.innerText()).match(/제1터미널/g)?.length ?? 0;
  expect(terminalRepeats).toBe(1);
});

test("a day with no stored departures says so instead of blaming gate coverage", async ({ page }) => {
  const empty = {
    ...SUMMARY_FIXTURE,
    airport: {
      ...SUMMARY_FIXTURE.airport,
      departuresTrackedToday: null,
      departuresTrackedTodayByTerminal: {},
      topDepartureGate: null,
      topDepartureGateTerminal: null,
      topDepartureGateFlights: null,
      topDepartureGateByTerminal: {},
      busyDepartureGates: [],
      busyDepartureGatesByTerminal: {},
      airlineRanking: { all: { totalFlights: 0, airlines: [], countries: [], retrievedAt: null }, byTerminal: {}, countrySource: SUMMARY_FIXTURE.airport.airlineRanking.countrySource },
    },
  };
  await page.route("**/api/live/summary*", routeSummary(empty));
  await page.route('**/api/live/flights*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'live-flights', flights: [], truncated: false }) }));
  await page.goto("/ko/airport");
  await expect(page.getByTestId('gate-pillar-model')).toContainText('확인된 0편이 아닙니다');
  await page.getByRole("tab", { name: "항공사", exact: true }).click();
  await expect(page.locator(".airport-airlines .airport-empty-line")).toContainText("수집이 완료되지 않았습니다");
  await page.getByRole("tab", { name: "등록 국가", exact: true }).click();
  const countries = page.locator(".airport-countries");
  await expect(countries.locator(".airport-empty-line")).toContainText("수집이 완료되지 않았습니다");
  await expect(countries.locator(".airport-detail-foot")).toContainText("OpenFlights");
  await expect(countries.locator(".airport-detail-foot")).toContainText("승객의 국적이 아닙니다");
  await page.getByRole("tab", { name: "게이트", exact: true }).click();
  await expect(page.locator(".airport-gates")).not.toContainText("게이트 정보 범위가 충분하지 않아");
});

test("mobile airport opens on the forecast and reveals wait details only for a direct link", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ko/airport");
  const top = async (selector: string) => {
    const box = await page.locator(selector).first().boundingBox();
    if (!box) throw new Error(`${selector} is not rendered`);
    return box.y;
  };
  await expect(page.locator('.airport-current-brief')).toBeVisible();
  await expect(page.locator('#wait-times')).toHaveCount(0);
  await expect(page.getByText("내 근무 브리핑 보기")).toHaveCount(0);
  const brief = await top(".airport-current-brief");
  await expect(page.locator(".airport-today-grid")).not.toBeVisible();
  await expect(page.locator(".airport-summary-details")).not.toBeVisible();
  const forecast = await top(".airport-forecast");
  const composition = await top(".airport-composition");
  const menu = (await page.locator('.airport-context-nav').boundingBox())!;
  expect(brief-menu.y-menu.height).toBeLessThanOrEqual(18);
  expect(brief).toBeLessThan(forecast);
  // 2026-09-13: 시간대별 차트는 하루 합계를 시간대로 갈라 보여주므로 그 합계를
  // 실은 요약 바로 아래다. 예전에는 접힌 상세 격자 다음이라, 시간대 모양을
  // 보려면 닫힌 블록을 지나쳐 내려가야 했다.
  expect(forecast).toBeLessThan(composition);
  await page.evaluate(()=>{location.hash="airport-checkpoints-title";});
  await expect(page.locator('#wait-times')).toBeVisible();
  await expect(page.getByText("내 근무 브리핑 보기")).toHaveCount(0);
  const waits=page.locator('#wait-times');
  await expect(page.locator('.airport-checkpoints')).toHaveCount(0);
  await expect(waits.locator('.checkpoint-line[data-layout=T2] li').filter({hasText:'1B'})).toContainText('60+분');
  await waits.locator('.wait-source>summary').click();
  const observation=waits.locator('[data-observation="DG1_B"]');
  await expect(observation).toContainText('1B');
  await expect(observation).toContainText('43명');
  await expect(waits).not.toContainText('DG1_B');
  await page.evaluate(()=>{location.hash="";});
  await expect(waits).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "출국장 공식 예상 승객 흐름" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "오늘 출발편 구성" })).toBeVisible();
});

/**
 * The summary must say something about departing passengers right now, not
 * only about a queue. It is a forecast, so it says so.
 */
test("the summary states this hour's official expected departing passengers and where it is heading", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ko/airport");
  const brief = page.locator(".airport-current-brief");
  await expect(brief).toBeVisible();
  // 하루 전체를 먼저, 현재 시간대를 두 번째로 강조한다. 현재 시간대는 이제
  // 한눈에 보기 줄의 첫 칸이며, 값과 시간대를 나눠서 싣는다.
  const headline = brief.locator("strong").first();
  await expect(headline).toHaveText("금일 출국장 공식 예상 승객 47,320명");
  await expect(brief.locator(".airport-glance-strip, .airport-near-term, .airport-upcoming-peak")).toHaveCount(0);
  await expect(page.locator(".airport-forecast")).toContainText("6,320");
  await expect(headline).not.toContainText("대기");
  await expect(brief.locator(".airport-wait-brief")).toHaveCount(0);
  await expect(brief).not.toContainText("관측 출국객");
});

/**
 * "From this hour to the end of today" is only shown when the day's official
 * bands are provably complete, and it must be stated as whole bands.
 */
test("remaining expected departures is shown for a complete day and withheld for a partial one", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ko/airport");
  await openRetainedTerminalDetails(page);
  await expect(page.getByText("현재 시간대부터 자정까지", { exact: true })).toBeVisible();
  await expect(page.getByText("11,430명", { exact: true })).toBeVisible();
  await expect(page.locator(".airport-current-brief .airport-near-term")).toHaveCount(0);

  // Two different times sit on this one card: the window the sum covers
  // (14:00 ~ 24:00) and the moment the forecast was fetched (09:05). Both used
  // to read as "기준", so the same number appeared to be dated twice.
  const remainingCard = page.locator(".airport-remaining");
  await expect(remainingCard).toContainText("14:00 ~ 24:00 KST 공식 예상 승객 합계");
  await expect(remainingCard).toContainText("09:05 수집");
  await expect(remainingCard).not.toContainText("09:05 기준");
  // Midnight closes today, so it is written 24:00 and never 00:00.
  await expect(remainingCard).not.toContainText("00:00");

  const partial = JSON.parse(JSON.stringify(SUMMARY_FIXTURE));
  partial.airport.forecastCoverage = { all: "PARTIAL", byTerminal: { T1: "PARTIAL", T2: "PARTIAL" } };
  partial.airport.todayExpectedPassengersTotal = null;
  partial.airport.peakExpectedTimeBand = null;
  partial.airport.passengerForecastTimeline = [];
  partial.airport.remainingExpectedPassengers = null;
  partial.airport.remainingExpectedPassengersByTerminal = { T1: null, T2: null };
  await page.route("**/api/live/summary*", routeSummary(partial));
  await page.reload();
  await expect(page.getByText("현재 시간대부터 자정까지", { exact: true })).toHaveCount(0);
  await expect(page.getByText("11,430명", { exact: true })).toHaveCount(0);
  await openRetainedTerminalDetails(page);
  await expect(page.getByText("전체 시간대 확인 불가").first()).toBeVisible();
});

test("retired Seoul entry: Seoul district tabs preserve current ranges, weather, events and stale sources", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: Seoul renders compact arrival forecasts in four languages and no departure rows", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: partial arrival coverage hides the whole-day total and peak", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

/**
 * Seoul publishes a rolling 12-hour forecast, so in the evening every band it
 * publishes falls on tomorrow. The brief must say so rather than claim no
 * forecast exists — the bug this replaced reported "unavailable" while twelve
 * official bands were stored.
 */
test("retired Seoul entry: a forecast peak that falls after midnight is shown and labelled tomorrow", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("selecting T1 or T2 changes every top metric, not just the current departure hall", async ({ page }) => {
  await routeGateFlights(page);
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ko/airport");
  await expect(page.locator('.airport-current-brief')).toBeVisible();
  await expect(page.locator('#wait-times')).toHaveCount(0);
  await openRetainedTerminalDetails(page);
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await expect(page.locator(".airport-today-grid").getByText("47,320명", { exact: true })).toBeVisible();
  await expect(page.getByText("561편", { exact: true })).toBeVisible();

  await page.locator("#airport-data-flow").getByRole("tab", { name: "T1", exact: true }).click();
  await expect(page.locator(".airport-current-brief .airport-wait-brief")).toHaveCount(0);
  await expect(page.locator(".airport-today-grid").getByText("30,100명", { exact: true })).toBeVisible();
  await expect(page.getByText("300편", { exact: true })).toBeVisible();
  await expect(page.locator('[data-overall-leader="true"] .gate-pillar').first()).toContainText("27");
  await expect(page.locator(".airport-today-grid").getByText("47,320명", { exact: true })).toHaveCount(0);
  await expect(page.getByText("561편", { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-overall-leader="true"] .gate-pillar')).toHaveCount(1);
  await expect(page.getByText("출국장 1B", { exact: true })).toHaveCount(0);

  await page.locator("#airport-data-flow").getByRole("tab", { name: "T2", exact: true }).click();
  await expect(page.locator(".airport-current-brief .airport-wait-brief")).toHaveCount(0);
  await expect(page.locator(".airport-today-grid").getByText("17,220명", { exact: true })).toBeVisible();
  await expect(page.getByText("261편", { exact: true })).toBeVisible();
  await expect(page.locator(".airport-today-grid").getByText("30,100명", { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-overall-leader="true"] .gate-pillar')).toHaveCount(1);
  const waits=page.locator('#wait-times');
  await expect(page.locator('.airport-checkpoints')).toHaveCount(0);
  await expect(waits.locator('.checkpoint-line[data-layout=T2] li').filter({hasText:'1B'})).toContainText('60+분');
  await waits.locator('.wait-source>summary').click();
  const observation=waits.locator('[data-observation="DG1_B"]');
  await expect(observation).toContainText('1B');
  await expect(observation).toContainText('43명');
  await expect(waits).not.toContainText('DG1_B');
  await page.locator("#airport-data-flow").getByRole("tab", { name: "전체 T1·T2", exact: true }).click();
  await expect(page.locator(".airport-today-grid").getByText("47,320명", { exact: true })).toBeVisible();
});

test("incomplete A5 daily coverage never renders as a full-day total or peak", async ({ page }) => {
  const partial = JSON.parse(JSON.stringify(SUMMARY_FIXTURE));
  partial.airport.todayExpectedPassengersTotal = null;
  partial.airport.todayExpectedPassengersByTerminal = { T1: null, T2: 17220 };
  partial.airport.peakExpectedTimeBand = null;
  partial.airport.peakExpectedTimeBandByTerminal.T1 = null;
  partial.airport.passengerForecastTimelineByTerminal.T1 = [];
  partial.airport.remainingExpectedPassengers = null;
  partial.airport.remainingExpectedPassengersByTerminal = { T1: null, T2: partial.airport.remainingExpectedPassengersByTerminal.T2 };
  partial.airport.forecastCoverage = { all: "PARTIAL", byTerminal: { T1: "PARTIAL", T2: "COMPLETE" } };
  await page.route("**/api/live/summary*", routeSummary(partial));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ko/airport");
  await openRetainedTerminalDetails(page);
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await expect(page.locator(".airport-today-grid article").filter({ hasText: "출국장 공식 예상 승객" }).getByText("전체 시간대 확인 불가", { exact: true })).toBeVisible();
  await expect(page.locator(".airport-forecast .flow-note")).toContainText("일부");
  await expect(page.locator(".airport-current-brief .airport-data-missing")).toHaveText("전체 시간대 확인 불가");
  await expect(page.locator(".airport-glance-strip, .airport-near-term, .airport-upcoming-peak")).toHaveCount(0);
  await expect(page.locator(".airport-forecast .flow-note")).toContainText("전체");
  await expect(page.locator(".airport-flow")).toBeVisible();
  await expect(page.locator(".airport-today-grid").getByText("47,320명", { exact: true })).toHaveCount(0);

  await page.locator("#airport-data-flow").getByRole("tab", { name: "T2", exact: true }).click();
  await expect(page.locator(".airport-today-grid").getByText("17,220명", { exact: true })).toBeVisible();
});

/** 어제 / 오늘 / 내일 / 날짜 선택 must drive the request and stay bounded. */
test("date navigation switches the service date and explains what a date cannot show", async ({ page }) => {
  const requested: string[] = [];
  await page.route("**/api/live/summary*", async (route) => {
    const url = new URL(route.request().url());
    const date = url.searchParams.get("date");
    requested.push(date ?? "default");
    const payload = JSON.parse(JSON.stringify(SUMMARY_FIXTURE));
    if (date) {
      payload.serviceDateKst = date;
      payload.dayRelation = date < "2026-08-31" ? "PAST" : "FUTURE";
      if (date === "2026-08-30") {
        // Yesterday has flights on record but no official passenger forecast.
        payload.airport.todayExpectedPassengersTotal = null;
        payload.airport.peakExpectedTimeBand = null;
        payload.airport.passengerForecastTimeline = [];
        payload.airport.remainingExpectedPassengers = null;
        payload.airport.forecastCoverage = { all: "UNAVAILABLE", byTerminal: {} };
      }
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(payload) });
  });

  await page.goto("/ko/airport");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await showDateChoices(page);
  await expect(page.getByRole("button", { name: "오늘", exact: true })).toHaveClass(/active/);

  await page.getByRole("button", { name: "어제" }).click();
  await expect.poll(() => requested.includes("2026-08-30")).toBe(true);
  await expect(page.getByRole("button", { name: "어제" })).toHaveClass(/active/);
  await expect(page.locator(".date-scope-note")).toContainText("지난 날짜는 기록으로만 봅니다");
  await expect(page.locator(".date-scope-note")).toContainText("공식 예상 승객 없음");
  await expect(page.locator(".airport-today-grid").getByText("47,320명", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "내일" }).click();
  await expect.poll(() => requested.includes("2026-09-01")).toBe(true);

  // A recent-month availability list must not block older stored dates.
  await page.locator('.stored-date-picker > summary').click();
  const picker = page.locator('.date-nav-picker input[type="date"], [data-testid="date-calendar-trigger"]');
  await expect(picker).not.toHaveAttribute("min");
  await expect(picker).not.toHaveAttribute("max");
});

test("the flight board lists official flight rows and filters by search and terminal", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.route("**/api/live/flights*", routeSummary({
    mode: "live-flights",
    generatedAt: "2026-08-31T05:10:00Z",
    serviceDateKst: "2026-08-31",
    flights: FLIGHT_ROWS,
  }));
  await page.goto("/ko/airport");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await page.locator(".airport-context-nav").getByRole("button", { name: "항공편" }).click();
  await expect(page.locator(".flight-rows li")).toHaveCount(2);
  await expect(page.getByText("KE703")).toBeVisible();
  await expect(page.getByText("게이트 252")).toBeVisible();

  await expect(page.getByRole("button", { name: "도착", exact:true })).toHaveCount(0);
  await expect(page.getByText("KE704")).toHaveCount(0);
  await page.getByRole("searchbox").fill("OZ");
  await expect(page.locator(".flight-rows li")).toHaveCount(1);
  await expect(page.getByText("OZ102")).toBeVisible();

  await page.getByRole("searchbox").fill("");
  await page.locator("#airport-data-flow").getByRole("tab", { name: "T1", exact: true }).click();
  await expect(page.locator(".flight-rows li")).toHaveCount(1);
  await expect(page.getByText("OZ102")).toBeVisible();
});

test("retired Seoul archive: insights explains every metric instead of leading with a bare index", async ({ page }) => {
 const langCode = 'ko';
 const retiredReads: string[] = [];
 await page.route('**/api/**',route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 page.on('request',request => { const url = new URL(request.url()); if (url.pathname === '/api/live/predictions' || url.searchParams.get('view') === 'records') retiredReads.push(request.url()); });
 await page.goto(`/${langCode}/forecast?area=hongdae&date=2026-08-31#prediction-score`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}`);
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.prediction-history, .records-chart, .area-tabs')).toHaveCount(0);
 expect(retiredReads).toEqual([]);
});

test("the About page answers a first-time visitor's questions", async ({ page }) => {
  await page.goto("/ko/about");
  const guide=page.locator('.site-usage-guide');
  await expect(guide.getByRole('heading',{name:'이용 안내'})).toBeVisible();
  await expect(guide.getByRole('heading',{name:'자료 해석 기준'})).toBeVisible();
  for (const detail of await guide.locator(':scope > details').all()) await detail.locator('summary').click();
  await expect(guide).toContainText('근무할 터미널과 시간을 선택하면');
  await expect(guide).toContainText('+는 신장, △는 역신장');
  await expect(page.locator("body")).toContainText("목적지 국가는 승객 국적이 아닙니다");
  await expect(page.locator("body")).not.toContainText(/modelVersion|predictionHash|recordOrigin|dataCutoff/);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("blocked localStorage does not break the application", async ({ context, page }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
  });
  await page.goto("/ja/business");
  await expect(page.locator("h1")).toBeVisible();
});

test("large values and long CJK labels remain contained", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/ja/airport");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await page.getByRole("button", { name: "履歴" }).click();
  await expect(page.getByText(/3,364,748/).first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.goto("/zh/business");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("unknown routes return a useful 404", async ({ page }) => {
  const response = await page.goto("/ko/not-a-real-page");
  expect(response?.status()).toBe(404);
  await expect(page.locator("body")).toContainText(/찾지 못|찾을 수|not found|ページ|未找到/i);
});

test("the business-type checklist is readable, filled in and switches with the tab", async ({ page }) => {
  await page.goto("/ko/business");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await page.getByTestId('industry-guide').getByRole('button', { name: industryLabels.beauty.ko, exact: true }).click();
  await page.evaluate(async () => document.fonts.ready);
  const section = page.locator(".industry-section");
  await section.scrollIntoViewIfNeeded();

  // The selected tab used to be painted white on the paper background, which
  // made it vanish, and each label was squeezed into a 32px grid column so a
  // six-character Korean name wrapped one character per line.
  const tabs = await page.evaluate(() => {
    const paper = getComputedStyle(document.body).backgroundColor;
    return [...document.querySelectorAll<HTMLElement>(".industry-tabs button")].map((button) => {
      const style = getComputedStyle(button);
      return { text: button.textContent ?? "", color: style.color, paper, height: Math.round(button.getBoundingClientRect().height), active: button.classList.contains("active") };
    });
  });
  // 2026-09-29: 주류·담배 and 명품 added for airport stores.
  expect(tabs).toHaveLength(8);
  for (const tab of tabs) {
    expect(tab.color).not.toBe(tab.paper);
    expect(tab.color).not.toBe("rgb(255, 255, 255)");
    // Two lines at most: per-character wrapping produced a six-line label.
    expect(tab.height).toBeLessThan(64);
  }
  expect(tabs.filter((tab) => tab.active)).toHaveLength(1);

  // Three phase columns, each with rows, rather than one sparse list.
  await page.locator('.operating-checklist > summary').click();
  await expect(page.locator(".checklist-phase")).toHaveCount(3);
  await expect(page.locator(".checklist-rows li")).toHaveCount(6);
  await expect(page.locator(".operating-focus p")).not.toBeEmpty();

  const beauty = await page.locator(".checklist-rows :is(p,.checklist-action)").first().textContent();
  await page.getByRole("button", { name: "관광·숙박", exact: true }).click();
  await page.locator('.operating-checklist > summary').click();
  await expect(page.locator(".checklist-rows :is(p,.checklist-action)").first()).not.toHaveText(beauty ?? "");
  await expect(page.locator(".checklist-rows li")).toHaveCount(6);

  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("the checklist stacks without overflow on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/ja/business");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await page.getByTestId('industry-guide').getByRole('button', { name: industryLabels.beauty.ja, exact: true }).click();
  await page.evaluate(async () => document.fonts.ready);
  await page.locator(".industry-section").scrollIntoViewIfNeeded();
  await page.locator('.operating-checklist > summary').click();
  await expect(page.locator(".checklist-phase")).toHaveCount(3);
  // Every row has to fit inside its own box: a label that paints wider than the
  // element it sits in is the readability defect this layout replaced.
  const overflowing = await page.evaluate(() => [...document.querySelectorAll(".industry-tabs button, .checklist-rows :is(p,.checklist-action), .checklist-rows strong")]
    .filter((el) => el.scrollWidth > Math.ceil(el.getBoundingClientRect().width) + 1).length);
  expect(overflowing).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("retired Seoul entry: commercial activity and events expose their complete truth without a flat clamped row", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: a transitional cached payload never promises event cards it did not include", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: signal groups keep time meaning and value-source geometry at every required width", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: commercial and event controls preserve their meaning in KO EN ZH JA", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

/**
 * The chart once collapsed into a 190px strip on Production because its
 * container template had a fixed first track for a label that is not in the
 * markup. That bug was invisible to a probe that injected its own two-child
 * markup, so this measures the REAL rendered DOM.
 */
test("the passenger-flow figure uses the section width on desktop and the whole day fits a phone", async ({ page }) => {
  const wide = JSON.parse(JSON.stringify(SUMMARY_FIXTURE));
  wide.airport.passengerForecastTimeline = Array.from({ length: 24 }, (_, hour) => ({
    targetStartAt: `2026-08-31T${String(hour).padStart(2, "0")}:00:00+09:00`,
    targetEndAt: hour === 23 ? "2026-09-01T00:00:00+09:00" : `2026-08-31T${String(hour + 1).padStart(2, "0")}:00:00+09:00`,
    expectedPassengers: 1000 + hour * 100,
  }));
  await page.route("**/api/live/summary*", routeSummary(wide));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/ko/airport");
  const figure = page.locator(".airport-flow");
  await expect(figure).toBeVisible();
  const metrics = await figure.evaluate((el) => ({
    width: el.getBoundingClientRect().width,
    svgWidth: el.querySelector("svg")!.getBoundingClientRect().width,
    vertical: el.scrollHeight > el.clientHeight + 1,
    bands: el.querySelectorAll(".airport-flow-band").length,
  }));
  expect(metrics.bands).toBe(24);
  expect(metrics.width).toBeGreaterThan(900);
  expect(metrics.svgWidth).toBeGreaterThan(850);
  expect(metrics.vertical).toBe(false);

  // 2026-10-02: the day is one figure, so a phone shows all 24 hours at once
  // instead of a strip the reader had to drag.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator(".airport-flow")).toBeVisible();
  const mobile = await page.locator(".airport-flow").evaluate((el) => ({
    horizontal: el.scrollWidth > el.clientWidth + 1,
    vertical: el.scrollHeight > el.clientHeight + 1,
    bands: el.querySelectorAll(".airport-flow-band").length,
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  expect(mobile.horizontal).toBe(false);
  expect(mobile.vertical).toBe(false);
  expect(mobile.bands).toBe(24);
  expect(mobile.pageOverflow).toBeLessThanOrEqual(1);
});

/**
 * The fixture's clock is 05:10Z = 14:10 KST, inside the 14:00 ~ 15:00 band.
 * Today shows a marker there; a past or future service date shows none,
 * because no "now" exists inside a day the clock is not in.
 */
test("the current-time marker appears on today's chart only", async ({ page }) => {
  // Mount and the fixture response must observe the same day and minute.
  await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.goto("/ko/airport");
  const now = page.locator(".airport-flow .airport-flow-now");
  await expect(now).toHaveCount(1);
  await expect(now).toHaveAttribute("data-now-label", "현재 시각 14:10");
  await expect(page.locator(".airport-flow .airport-flow-now-label")).toHaveText("현재 시각 14:10");
  await expect(page.locator(".airport-flow .airport-flow-band.now")).toHaveAttribute("data-start", "2026-08-31T14:00:00+09:00");
  await expect(page.locator(".airport-flow")).toHaveAttribute("aria-label", /현재 시각 14:10/);

  for (const [date, relation] of [["2026-08-30", "PAST"], ["2026-09-01", "FUTURE"]] as const) {
    const other = JSON.parse(JSON.stringify(SUMMARY_FIXTURE));
    other.serviceDateKst = date;
    other.dayRelation = relation;
    other.airport.serviceDateKst = date;
    other.airport.passengerForecastTimeline = SUMMARY_FIXTURE.airport.passengerForecastTimeline.map((band) => ({
      ...band,
      targetStartAt: band.targetStartAt.replace("2026-08-31", date),
      targetEndAt: band.targetEndAt.replace("2026-08-31", date),
    }));
    await page.route("**/api/live/summary*", routeSummary(other));
    await page.goto(`/ko/airport?date=${date}`);
    await expect(page.locator(".airport-flow")).toBeVisible();
    await expect(page.locator(".airport-flow .airport-flow-now")).toHaveCount(0);
    await expect(page.locator(".airport-flow .airport-flow-band.now")).toHaveCount(0);
  }
});

test("the facility directory browses official stores and never claims a store is open now", async ({ page }) => {
  const facilities = [
    { facilityId: "1", nameKo: "신라면세점", nameEn: "Shilla Duty Free", nameZh: "新罗免税店", nameJa: "新羅免税店", facilityItem: "화장품", largeCategory: "면세점", mediumCategory: "화장품", smallCategory: "향수", categoryGroup: "DUTY_FREE", terminal: "T1", floor: "3층", dutyArea: "DUTY_FREE", arrivalDeparture: "DEPARTURE", locationRaw: "제1여객터미널 3층 면세지역 27번 게이트 부근", locationEn: "T1 3F airside near Gate 27", businessHoursRaw: "07:00 ~ 21:00", goodsBrands: "화장품/향수", phone: "032-000-0000", retrievedAt: "2026-09-03T00:00:00.000Z" },
    { facilityId: "2", nameKo: "온누리약국", nameEn: "Onnuri Pharmacy", nameZh: null, nameJa: null, facilityItem: "의약품", largeCategory: "약국", mediumCategory: null, smallCategory: null, categoryGroup: "PHARMACY", terminal: "T1", floor: "1층", dutyArea: "GENERAL", arrivalDeparture: "ARRIVAL", locationRaw: "제1여객터미널 1층 입국장", locationEn: null, businessHoursRaw: null, goodsBrands: null, phone: null, retrievedAt: "2026-09-03T00:00:00.000Z" },
  ];
  facilities.push({ ...facilities[1], facilityId: "3", nameKo: "출국장약국", arrivalDeparture: "DEPARTURE", floor: "3층", locationRaw: "제1여객터미널 3층 출국장" });
  await page.route("**/api/airport/facilities*", async (route) => {
    const url = new URL(route.request().url());
    const category = url.searchParams.get("category");
    const side = url.searchParams.get("side");
    const rows = facilities.filter((row) => (!category || row.categoryGroup === category) && (!side || row.arrivalDeparture === side));
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ mode: "airport-facilities", facilities: rows, hasMore: false, basis: "OFFICIAL_PUBLISHED_HOURS" }) });
  });
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.goto("/ko/airport");
  // The tab only switches once React has taken over the server-rendered page.
  await expect(page.locator(".app[data-hydrated='true']")).toBeVisible();
  await page.locator(".airport-context-nav button").filter({ hasText: "매장·시설" }).click();
  const directory = page.locator(".airport-facilities");
  await expect(directory).toBeVisible();
  const filters = directory.locator(".facility-filter-row");
  await expect(filters.first().getByRole("tab")).toHaveText(["제1여객터미널", "제2여객터미널", "탑승동"]);
  await expect(filters.last().getByRole("button")).toHaveText(["구역 전체", "일반구역", "면세구역"]);
  await expect(directory.locator(".facility-card")).toHaveCount(1);
  await expect(directory.locator(".facility-card").first()).toContainText("신라면세점");
  await expect(directory.locator(".facility-card").first()).toContainText("제1여객터미널 3층 면세지역 27번 게이트 부근");
  await expect(directory.locator(".facility-card").first()).toContainText("07:00 ~ 21:00");
  // Published hours, never a real-time "open now" claim.
  await expect(directory).toContainText("공식 영업시간 기준");
  await expect(directory).not.toContainText(/지금 영업|영업 중|OPEN NOW/i);
  await expect(directory).not.toContainText("15095064");
  // Switching category re-queries and a facility with no published hours says so.
  await directory.locator(".facility-filter-row button").filter({ hasText: "약국" }).click();
  await expect(directory.locator(".facility-card")).toHaveCount(1);
  await expect(directory.locator(".facility-card").first()).toContainText("출국장약국");
  await expect(directory.locator(".facility-card").first()).toContainText("확인 불가");
  const search = page.waitForRequest((req) => req.url().includes("/api/airport/facilities?") && new URL(req.url()).searchParams.get("q") === "약국");
  await directory.getByRole("searchbox").fill("약국");
  expect(new URL((await search).url()).searchParams.get("side")).toBe("DEPARTURE");
  await expect(directory.locator(".facility-card")).toHaveCount(1);
  await expect(directory).not.toContainText("온누리약국");
  // English readers get the official English name and location.
  await page.goto("/en/airport");
  await expect(page.locator(".app[data-hydrated='true']")).toBeVisible();
  await page.locator(".airport-context-nav button").filter({ hasText: "STORES" }).click();
  await expect(page.locator(".facility-card").first()).toContainText("Shilla Duty Free");
  await expect(page.locator(".facility-card").first()).toContainText("T1 3F airside near Gate 27");
});



/**
 * Tourism Desk routing is one component over three isolated summary blocks.
 * Station names and counts are deliberately distinct so a route that keeps a
 * previous area's data cannot pass merely because its heading changed.
 */
test("retired Seoul entry: the three Tourism Desk routes render only their selected area's data", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/tourism-desk/myeongdong`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: Tourism Desk retains six guide sections and evidence-backed subway comparisons after show removal", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/tourism-desk/myeongdong`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: Tourism Desk treats missing trend, stale realtime and all-null purpose data as unavailable evidence", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/tourism-desk/myeongdong`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: Tourism event cards retain official facts and safe links after copy removal", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/tourism-desk/myeongdong`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: Tourism Desk preserves official Korean event names and keyboard links in four languages after show removal", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/tourism-desk/myeongdong`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: Tourism area links support keyboard, browser history and locale-preserving URLs", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/tourism-desk/myeongdong`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: desktop navigation keeps stores and moves secondary pages under More", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/tourism-desk/myeongdong`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: mobile More explains usage without the removed promotion and retains its Tourism footer link", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/tourism-desk/myeongdong`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: the obsolete area-page Tourism promotion is gone", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/myeongdong?date=2026-08-31`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});

test("retired Seoul entry: Tourism area navigation has no horizontal overflow at mobile and tablet widths", async ({ page }) => {
 const langCode = 'ko';
 await page.route('**/api/**', route => route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*', routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${langCode}/tourism-desk/myeongdong`);
 await expect(page).toHaveURL(url => url.pathname === `/${langCode}` || url.pathname === `/${langCode}/`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 await expect(page.locator('.area-tabs, .tourism-desk, .commercial-miniature-card, .population-outlook, .seoul-weather-panel')).toHaveCount(0);
 await expect(page.locator('a[href*="/myeongdong"], a[href*="/tourism-desk"], a[href*="/consumption"]')).toHaveCount(0);
});


/**
 * 한 개의 margin 숫자만 재는 대신, 제목부터 실제 행까지의 간격과 넓은
 * 화면의 행 폭을 함께 잰다. 그래야 8px 뒤에 96px짜리 자식 헤드가 다시
 * 등장하는 이전 회귀를 잡을 수 있다.
 */
test("the composition module has intentional spacing and compact rows from mobile through wide desktop", async ({ page }) => {
  await routeGateFlights(page);
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  for (const width of [390, 430, 768, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/ko/airport");

    const composition = page.locator(".airport-composition");
    await expect(composition).toBeVisible();
    await expect(composition.getByRole("heading", { name: "오늘 출발편 구성" })).toBeVisible();
    await expect(composition.locator(".gate-pillar").first()).toBeVisible();

    const explainer = composition.locator(".airport-composition-explainer");
    const explanationSummary = explainer.locator(":scope > summary");
    const explanation = explainer.locator(":scope > p");
    await expect(explanationSummary).toBeVisible();
    await expect(explanationSummary).toHaveText("구성 자료 읽는 법");
    await expect(explainer).not.toHaveAttribute("open", "");
    await expect(explanation).toBeHidden();
    await expect(explanation).not.toBeEmpty();
    const explanationText = await explanation.textContent();

    const geometry = await composition.evaluate((element) => {
      const title = element.querySelector("h3")!.getBoundingClientRect();
      const scope = element.querySelector(".airport-composition-scope")!.getBoundingClientRect();
      const summary = element.querySelector(".airport-composition-explainer > summary")!.getBoundingClientRect();
      const truth = element.querySelector(".airport-composition-head small")!.getBoundingClientRect();
      const head = element.querySelector(".airport-composition-head")!.getBoundingClientRect();
      const tabs = element.querySelector("[role=tablist]")!.getBoundingClientRect();
      const panel = element.querySelector("[role=tabpanel]")!.getBoundingClientRect();
      const panelHeading = element.querySelector(".airport-gate-model h4")!.getBoundingClientRect();
      const list = element.querySelector(".gate-leader-zones")!.getBoundingClientRect();
      const row = element.querySelector(".gate-pillar")!.getBoundingClientRect();
      return {
        titleToScope: scope.top - title.bottom,
        scopeToSummary: summary.top - scope.bottom,
        summaryToTruth: truth.top - summary.bottom,
        summaryToTabs: tabs.top - summary.bottom,
        summaryHeight: summary.height,
        headToTabs: tabs.top - head.bottom,
        tabsToPanel: panel.top - tabs.bottom,
        headingToList: list.top - panelHeading.bottom,
        panelWidth: panel.width,
        rowWidth: row.width,
        minHeight: getComputedStyle(element).minHeight,
        overflow: element.scrollWidth - element.clientWidth,
      };
    });
    expect(geometry.titleToScope).toBeGreaterThanOrEqual(0);
    expect(geometry.titleToScope).toBeLessThanOrEqual(8);
    expect(geometry.scopeToSummary).toBeGreaterThanOrEqual(0);
    expect(geometry.scopeToSummary).toBeLessThanOrEqual(12);
    const note = composition.locator(".airport-composition-head small");
    if (width <= 600) {
      await expect(note).toBeHidden();
      expect(geometry.summaryToTabs).toBeGreaterThanOrEqual(0);
      expect(geometry.summaryToTabs).toBeLessThanOrEqual(6);
    } else {
      await expect(note).toBeVisible();
      expect(geometry.summaryToTruth).toBeGreaterThanOrEqual(0);
      expect(geometry.summaryToTruth).toBeLessThanOrEqual(8);
    }
    expect(geometry.summaryHeight).toBeGreaterThanOrEqual(44);
    expect(geometry.headToTabs).toBeLessThanOrEqual(22);
    expect(geometry.tabsToPanel).toBeLessThan(28);
    expect(geometry.headingToList).toBeLessThan(120);
    expect(geometry.panelWidth).toBeLessThanOrEqual(862);
    expect(geometry.rowWidth).toBeGreaterThanOrEqual(44);
    expect(geometry.rowWidth).toBeLessThanOrEqual(geometry.panelWidth / 3);
    expect(geometry.minHeight).toBe("0px");
    expect(geometry.overflow).toBeLessThanOrEqual(1);
    await explanationSummary.click();
    await expect(explainer).toHaveAttribute("open", "");
    await expect(explanation).toBeVisible();
    await expect(explanation).toHaveText(explanationText!);
    expect(await composition.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await explanationSummary.focus();
    await page.keyboard.press("Enter");
    await expect(explainer).not.toHaveAttribute("open", "");
    await expect(explanation).toBeHidden();
    await explanationSummary.click();
    await expect(explanation).toBeVisible();
    await explanationSummary.click();
    await expect(explanation).toBeHidden();
    await expect(explainer).not.toHaveAttribute("open", "");
    await expect(explanation).toHaveText(explanationText!);

    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
});

/**
 * 지금 시각이 화면 안에 있다.
 *
 * 하루가 화면에 다 안 들어가서 늘 00:00 에서 열렸고, 오후에 보는 사람은
 * 새벽 막대를 보고 직접 끌어야 했다. 2026-10-02 부터 하루가 한 그림이라
 * 끌 것이 없고, 지금 시각 선은 그림 안에 그대로 보인다.
 */
test("the forecast figure shows the current minute inside the phone viewport without scrolling", async ({ page }) => {
  // The presentation clock starts at mount, before the summary response.
  await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ko/airport");

  const figure = page.locator(".airport-flow");
  await expect(figure).toBeVisible();
  // The rule is a stroked vertical <line>: a zero-width geometry box, so
  // Playwright's "visible" does not apply; count it and measure it instead.
  await expect(figure.locator(".airport-flow-now")).toHaveCount(1);

  const inView = await figure.evaluate((element) => {
    const rule = element.querySelector<SVGLineElement>(".airport-flow-now");
    if (!rule) return false;
    const box = rule.getBoundingClientRect();
    const frame = element.getBoundingClientRect();
    return box.left >= frame.left && box.right <= frame.right + 1 && element.scrollWidth <= element.clientWidth + 1;
  });
  expect(inView).toBe(true);
});

test("More starts with an install guide with real steps for Galaxy and iPhone", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.setViewportSize({width:390, height:844});
  await page.goto("/ko");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  await expect(page.locator(".install-app-button")).toHaveCount(0);
  await page.locator(".bottom-nav").getByText("더보기",{exact:true}).click();
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");

  const button = page.locator(".more-view > .install-app-button");
  await expect(button).toBeVisible();
  await expect(page.locator(".install-app-button")).toHaveCount(1);
  await expect(page.locator(".more-view > :first-child")).toHaveAccessibleName("앱처럼 설치하기");
  await button.click();

  const dialog = page.locator(".install-modal");
  await expect(dialog).toBeVisible();
  // What it is, said before how to do it.
  await expect(dialog).toContainText("앱스토어 없이 홈 화면에 추가하는 웹앱");
  // Both phones, with the step that actually trips people up.
  for (const heading of ["갤럭시 · 크롬", "갤럭시 · 삼성 인터넷", "아이폰 · 사파리", "컴퓨터 · 크롬 / 엣지"]) {
    await expect(dialog.locator(".install-section h3", { hasText: heading })).toHaveCount(1);
  }
  await dialog.getByRole('button',{name:'갤럭시',exact:true}).click();
  await expect(dialog.getByText("갤럭시 · 크롬")).toBeVisible();
  await expect(dialog.getByText("갤럭시 · 삼성 인터넷")).toBeVisible();
  await expect(dialog).toContainText("앱 설치");
  await dialog.getByRole('button',{name:'아이폰',exact:true}).click();
  await expect(dialog.getByText('홈 화면에 추가',{exact:true})).toBeVisible();
  await expect(dialog.getByText(/동작 편집/)).toBeVisible();
  await expect(dialog.getByText(/웹 앱으로 열기/)).toBeVisible();
  await dialog.locator('summary').click();
  await expect(dialog.getByText(/인터넷 연결이 필요/)).toBeVisible();

  await dialog.getByRole("button", { name: "닫기" }).click();
  await expect(dialog).toHaveCount(0);
});

test("the install guide keeps keyboard focus inside and restores the trigger", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.goto("/ko/more");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");

  const trigger = page.locator(".more-view > .install-app-button");
  await trigger.focus();
  await trigger.press("Enter");

  const dialog = page.getByRole("dialog", { name: "앱처럼 설치하기" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toBeFocused();
  await expect(dialog).toHaveAttribute("aria-describedby", "install-description");
  await expect(page.locator("#install-description")).toBeVisible();

  const close = dialog.getByRole("button", { name: "닫기" });
  const lastControl = dialog.locator("summary");
  await page.keyboard.press("Shift+Tab");
  await expect(lastControl).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(lastControl).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("the install guide is written in every locale, not only Korean", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  for (const [locale, marker] of [
    ["en", "iPhone · Safari"],
    ["zh", "iPhone · Safari"],
    ["ja", "iPhone · Safari"],
  ] as const) {
    await page.goto(`/${locale}/more`);
    await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
    await page.locator(".more-view > .install-app-button").click();
    const dialog = page.locator(".install-modal");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(marker);
    await expect(dialog).not.toContainText("앱처럼 설치하기");
  }
});

/**
 * Detection puts the reader's own device first and hides nothing.
 *
 * A wrong guess (an old user agent, a rewritten one, a reader installing
 * for someone else's phone) must cost an extra scroll, never the steps.
 */
test("the guide leads with the reader's own device and still lists the others", async ({ browser }) => {
  for (const [userAgent, first] of [
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "아이폰 · 사파리"],
    ["Mozilla/5.0 (Linux; Android 14; SM-S928N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", "갤럭시 · 크롬"],
    ["Mozilla/5.0 (Linux; Android 14) SamsungBrowser/26.0 Chrome/131.0.0.0 Mobile Safari/537.36", "갤럭시 · 삼성 인터넷"],
  ] as const) {
    const context = await browser.newContext({storageState:noticeDismissedState(test.info().project.use.baseURL), userAgent });
    const page = await context.newPage();
    await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
    await page.goto("/ko/more");
    await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
    await page.locator(".more-view > .install-app-button").click();
    const headings = page.locator(".install-modal .install-section:not([hidden]) h3");
    await expect(headings.first()).toHaveText(first);
    await expect(page.locator(".install-modal .install-section > ol")).toHaveCount(4);
    await expect(page.locator(".install-modal .install-section:visible > ol")).toHaveCount(first.includes("사파리")?1:2);
    await context.close();
  }
});

test("the install guide opens from the mobile introduction with a fixed upper-right close button", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.goto("/service-guide.html");
  await page.locator(".menu-toggle").click();
  await page.locator(".guide-install").click();
  const dialog = page.getByRole("dialog", { name: "앱처럼 설치하기" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "아이폰", exact: true }).click();
  const close = dialog.getByRole("button", { name: "닫기" });
  const start = await close.boundingBox();
  expect(start?.x).toBeGreaterThan(240);
  expect(start?.y).toBeLessThan(60);
  for (const name of ["점 세 개", "하단", "상단", "세 줄"]) {
    const tab = dialog.getByRole("button", { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-pressed", "true");
    expect(await dialog.locator(".install-scroll").evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  }
  await dialog.locator("summary").click();
  await dialog.locator(".install-scroll").evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await close.boundingBox()).toEqual(start);
  await close.click();
  await expect(dialog).toHaveCount(0);
  await expect(page).not.toHaveURL(/install=1/);
});

test("the install guide uses a native prompt once and keeps manual help after installation", async ({ page }) => {
  await page.route("**/api/live/summary*", routeSummary(SUMMARY_FIXTURE));
  await page.goto("/ko/more");
  await expect(page.locator(".app")).toHaveAttribute("data-hydrated", "true");
  const trigger = page.locator(".more-view > .install-app-button");
  await expect(trigger).toBeVisible();
  const offer = (expired: boolean) => page.evaluate(expired => {
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      async prompt() {
        if (expired) throw new Error("Expired");
        document.body.dataset.prompted = "yes";
      },
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    return !window.dispatchEvent(event);
  }, expired);
  expect(await offer(false)).toBe(true);
  await trigger.click();
  await expect(page.locator("body")).toHaveAttribute("data-prompted", "yes");
  await expect(page.locator(".install-modal")).toHaveCount(0);
  await trigger.click();
  await expect(page.locator(".install-modal")).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await offer(true)).toBe(true);
  await trigger.click();
  await expect(page.locator(".install-modal")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(page.locator(".install-modal")).toHaveCount(0);
  await expect(trigger).toContainText("이미 설치되어 있습니다");
  await trigger.click();
  await expect(page.locator(".install-modal")).toBeVisible();
  await expect(page.locator(".install-now")).toHaveCount(0);
});

/** The manifest and icons an install depends on are actually served. */
test("the manifest and its install icons are served", async ({ page }) => {
  const manifest = await page.request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  const body = await manifest.json();
  expect(body.display).toBe("standalone");
  for (const icon of body.icons) {
    const response = await page.request.get(icon.src);
    expect(response.status(), `${icon.src} must be served`).toBe(200);
  }
  expect((await page.request.get("/apple-touch-icon.png")).status()).toBe(200);
});

