import type { Metadata } from "next";

const configuredOrigin = process.env.NEXT_PUBLIC_SITE_ORIGIN?.trim();
export const isStagingDeployment = process.env.RPK_DEPLOYMENT_STAGE === "staging";

function normalizeOrigin(value: string | undefined): string {
  if (!value) return "http://localhost:3000";
  const url = new URL(value);
  const isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !isLoopback) {
    throw new Error("NEXT_PUBLIC_SITE_ORIGIN must use HTTPS outside localhost.");
  }
  return url.origin;
}

/**
 * Canonical origin for independently deployed production builds.
 * Production deployment is blocked by scripts/validate-production-env.mjs
 * when NEXT_PUBLIC_SITE_ORIGIN is missing or not HTTPS.
 */
export const siteOrigin = normalizeOrigin(configuredOrigin);

/**
 * The Kori share image has a versioned URL so social
 * crawlers can fetch the new card without reusing the previous image cache.
 */
export const socialImage = { url: `${siteOrigin}/og-kori-20261222.png`, width: 1200, height: 600, type: "image/png", alt: "KORETAIL" } as const;
// Owner-approved service description for search and shared links
export const shareDescription = "인천공항 시간대별 예상 여객과 출발편 집중시간, 국가별 여객 흐름, 주요 휴일과 도착국 면세한도를 확인하세요. 날짜·터미널별로 비교하며 공식 출처와 자료 기준일을 함께 봅니다.";
export const seoLocales = ["ko", "en", "zh", "ja"] as const;
export type SeoLocale = typeof seoLocales[number];
/**
 * Flat, indexable pages served by app/[locale]/[slug]. Tourism Desk is kept
 * out of this list because its indexable pages have an additional area
 * segment; the old flat URL is a permanent redirect, not duplicate content.
 */
export const standaloneSeoSlugs = ["myeongdong", "hongdae", "seongsu", "itaewon", "airport-glance", "airport", "airport-countries", "airport-prepare", "forecast", "where-to", "consumption", "business", "about", "more"] as const;
export const airportTravelGuideSlugs = ["departure-wait", "monthly-passengers"] as const;
export const airportTravelGuidePaths = airportTravelGuideSlugs.map(guide=>"/ko/airport-guides/"+guide);
export const tourismDeskAreas = ["myeongdong", "hongdae", "seongsu", "itaewon"] as const;
export type TourismDeskArea = typeof tourismDeskAreas[number];
// The old predictions URL remains a locale-preserving redirect; advertise only canonical pages.
export const seoSlugs = [...standaloneSeoSlugs, "predictions", "tourism-desk"] as const;
export type SeoSlug = typeof seoSlugs[number];

const names = {
  myeongdong: { ko: "명동", en: "Myeongdong", zh: "明洞", ja: "明洞" },
  hongdae: { ko: "홍대", en: "Hongdae", zh: "弘大", ja: "弘大" },
  seongsu: { ko: "성수", en: "Seongsu", zh: "圣水", ja: "聖水" },
  itaewon: { ko: "이태원", en: "Itaewon", zh: "梨泰院", ja: "梨泰院" },
} as const;


export function pageTitle(locale: SeoLocale, slug?: SeoSlug, tourismArea: TourismDeskArea = "myeongdong") {
  // The home is the airport glance (PR #357), so it carries the approved glance copy.
  if (!slug) return pageTitle(locale, "airport-glance");
  if (slug === "tourism-desk") {
    const name = names[tourismArea][locale];
    return {
      ko: `${name} 관광안내 근무 브리핑 (시험 운영) | KORETAIL`,
      en: `${name} Guide Desk Briefing (Pilot) | KORETAIL`,
      zh: `${name}旅游咨询工作简报（试运行）| KORETAIL`,
      ja: `${name} 観光案内スタッフ向けブリーフィング（試験運用）| KORETAIL`,
    }[locale];
  }
  if (slug in names) {
    const name = names[slug as keyof typeof names][locale];
    return {
      ko: `${name} 실시간 혼잡과 공식 혼잡 예측 | KORETAIL`,
      en: `${name} Live Crowding & Official Forecast | KORETAIL`,
      zh: `${name}实时拥挤与官方预测 | KORETAIL`,
      ja: `${name}のリアルタイム混雑と公式予測 | KORETAIL`,
    }[locale];
  }
  const titles: Record<Exclude<SeoSlug, keyof typeof names | "tourism-desk">, Record<SeoLocale, string>> = {
    'airport-countries':{ko:'노선 국가별 여객 흐름 | KORETAIL',en:'Route Country Passenger Trends | KORETAIL',zh:'航线国家旅客趋势 | KORETAIL',ja:'路線国別の旅客動向 | KORETAIL'},
    'airport-prepare':{ko:'국가별 입국 면세 한도와 세관 신고 | KORETAIL',en:'Major Holidays and Arrival Allowances | KORETAIL',zh:'主要节假日与入境免税额度 | KORETAIL',ja:'主な祝日と入国時免税枠 | KORETAIL'},
    'where-to':{ko:'서울 한눈에 · 서울 4개 지역 비교 | KORETAIL',en:'Seoul at a Glance · Four Seoul Districts | KORETAIL',zh:'首尔一览 · 首尔四区比较 | KORETAIL',ja:'ソウルひと目で・ソウル4エリア比較 | KORETAIL'},
    consumption:{ko:'요즘 뜨는 소비 · 업종별 관측 변화 | KORETAIL',en:'Observed Consumption Changes by Industry | KORETAIL',zh:'近期消费 · 各行业观测变化 | KORETAIL',ja:'最近の消費・業種別観測の変化 | KORETAIL'},
    'airport-glance': {ko:'코리테일 KORETAIL | 인천공항 항공편·여객 흐름·여행 준비 정보',en:'Incheon Airport Flights, Passenger Trends & Travel Preparation | KORETAIL',zh:'仁川机场航班、旅客趋势与出行准备 | KORETAIL',ja:'仁川空港のフライト・旅客動向・旅行準備 | KORETAIL'},
    airport: { ko: "인천공항 출국장 대기·예상 출국객·항공편 | KORETAIL", en: "Incheon Airport T1·T2 Departure-Hall Forecasts & Flights | KORETAIL", zh: "仁川机场T1·T2出境大厅预报与航班 | KORETAIL", ja: "仁川空港T1・T2 出国場予告・フライト・混雑 | KORETAIL" },
    predictions: { ko: "지역 인구 예측·기록 관리 | KORETAIL", en: "Population Outlook & Records | KORETAIL", zh: "区域人口预测与记录 | KORETAIL", ja: "地域人口の予測と記録 | KORETAIL" },
    forecast: { ko: "서울·인천공항 공식 기록과 숫자 설명 | KORETAIL", en: "Seoul & Incheon Official Records Explained | KORETAIL", zh: "首尔与仁川机场官方记录与数据说明 | KORETAIL", ja: "ソウル・仁川空港の公式記録と数値の説明 | KORETAIL" },
    business: { ko: "인천공항·매장 운영 브리핑 | KORETAIL", en: "Incheon Airport & Store Operations Briefing | KORETAIL", zh: "仁川机场与门店运营简报 | KORETAIL", ja: "仁川空港・店舗運営ブリーフィング | KORETAIL" },
    about: { ko: "코리테일 소개 | 인천공항 중심 데이터 서비스 KORETAIL", en: "About KORETAIL — What It Shows and How", zh: "关于 KORETAIL — 展示什么、如何呈现", ja: "KORETAIL について — 何をどう表示するか" },
    more: { ko: "KORETAIL 데이터 출처·방법론", en: "KORETAIL Data Sources & Methodology", zh: "KORETAIL 数据来源与方法", ja: "KORETAIL データ出典・方法論" },
  };
  return titles[slug as Exclude<SeoSlug, keyof typeof names | "tourism-desk">][locale];
}

export function pageDescription(locale: SeoLocale, slug?: SeoSlug, tourismArea: TourismDeskArea = "myeongdong") {
  if (!slug) return pageDescription(locale, "airport-glance");
  if (slug === "tourism-desk") {
    const name = names[tourismArea][locale];
    return {
      ko: `${name} 관광안내 근무 전에 확인할 공식 혼잡 상태, 날씨, 행사기간, 대표역 승하차 흐름과 자료의 한계를 한 화면에서 봅니다. 시험 운영입니다.`,
      en: `A pre-shift guide desk view for ${name}: official crowd conditions, weather, event periods, representative-station flow and the limits of each source. A pilot screen.`,
      zh: `${name}旅游咨询工作前简报：在同一页面查看官方拥挤状况、天气、活动期间、代表车站乘降趋势及各资料的局限。此为试运行页面。`,
      ja: `${name}の観光案内勤務前に、公式の混雑状況、天気、イベント期間、代表駅の乗降傾向と各資料の限界を一画面で確認できます。試験運用です。`,
    }[locale];
  }
  if (slug in names) {
    const name = names[slug as keyof typeof names][locale];
    return {
      ko: `${name}의 지금 혼잡 상태와 인원 범위, 서울시 공식 예측 기준 가장 붐빌 시간, 날씨와 인근 행사를 확인하세요. 모두 공식 데이터입니다.`,
      en: `See ${name}'s current crowding and headcount range, the busiest hour ahead in Seoul's official forecast, the weather and nearby events — all official data.`,
      zh: `查看${name}当前拥挤状况与人数区间、首尔市官方预测中最拥挤的时段、天气与附近活动，全部为官方数据。`,
      ja: `${name}の現在の混雑と人数レンジ、ソウル市公式予測で最も混雑する時間、天気と周辺イベントを確認できます。すべて公式データです。`,
    }[locale];
  }
  const descriptions: Record<Exclude<SeoSlug, keyof typeof names | "tourism-desk">, Record<SeoLocale, string>> = {
    'airport-countries':{ko:'운항 노선 국가 기준 월별 출발 여객과 증감을 비교하고 관련 공식 일정을 확인합니다. 승객 국적 통계가 아닙니다.',en:'Compare monthly departures by route country and related official calendar dates. These are not passenger nationality statistics.',zh:'比较按航线国家划分的月度出发旅客及相关官方日程，不代表旅客国籍。区分历史实绩与未来日程，并提供相关数据的基准月份。',ja:'路線国別の月間出発旅客と公式日程を比較。旅客の国籍統計ではありません。過去の実績と今後の日程を区別して確認できます。'},
    'airport-prepare':{ko:'일본, 베트남 등 목적지의 입국 면세 한도와 세관 신고 조건을 살펴보세요. 일반 물품·주류·담배 기준, 공식 출처와 검토일을 제공합니다.',en:'Review major holidays and destination arrival allowances with applicable conditions, official sources and review dates.',zh:'查看主要节假日及按适用条件区分的入境免税额度，附官方来源和核查日期。请确认居民身份、年龄和停留时间等适用条件。',ja:'主な祝日と条件別の入国時免税枠を、公式出典と確認日とともに確認できます。居住者区分や年齢、滞在期間などの適用条件も確認してください。'},
    'where-to':{ko:'명동·성수·홍대·이태원의 현재 공식 혼잡과 실제 제공되는 날씨를 기준시각과 함께 비교하고 지역 상세로 이동하세요.',en:'Compare official crowd conditions and available weather in Myeongdong, Seongsu, Hongdae and Itaewon, with source times and links to area details.',zh:'比较明洞、圣水、弘大、梨泰院官方拥挤情况与已有天气资料，查看基准时间及地区详情。',ja:'明洞・聖水・弘大・梨泰院の公式混雑と提供されている天気を基準時刻とともに比較し、エリア詳細へ。'},
    consumption:{ko:'지역별 모든 보유 업종의 월간 카드 결제 관측을 같은 날짜·시간에 맞춰 비교합니다. 결측·보유 기간·금액 범위를 구분하며 전체 매출로 해석하지 않습니다.',en:'Compare retained industry card-payment observations by month at matching days and hours. Missing data, coverage and amount ranges remain explicit; these are not total sales.',zh:'将地区各已收录行业的月度银行卡支付观测按相同日期与小时比较，区分缺失、期间与金额范围，非全量销售额。',ja:'地域別の全保有業種の月次カード決済観測を同じ日付・時間で比較。欠損・保有期間・金額範囲を明示し、売上全数とは解釈しません。'},
    'airport-glance': {ko:'코리테일(KORETAIL)에서 인천공항 T1·T2 출국장 대기시간, 오늘 출발편과 예상 출국객, 한국수출입은행 자료로 계산한 참고용 면세환율을 확인하세요. 월별 여객 통계와 국가별 입국 면세 한도도 볼 수 있습니다.',en:'KORETAIL shows Incheon International Airport (ICN) flights, hourly passenger forecasts, passenger trends by destination, indicative duty-free rates based on Export-Import Bank of Korea data and duty-free allowances. Source dates and references accompany the data.',zh:'查看仁川机场T1主楼、卫星厅和T2的出发航班、目的地、出境区等候时间及根据韩国进出口银行数据计算的免税参考汇率。按所选日期查看各国航班比例、上月日均比较和未来时段航班集中的区域，并区分航班数量与旅客人数。',ja:'仁川空港のT1本館・搭乗棟・T2の出発便、目的地、出国場の待ち時間と、韓国輸出入銀行のデータから算出した免税参考レートを確認できます。選択日の国別便数の割合、前月の日平均との比較、今後の出発便が集中するエリアを、旅客数と区別して表示します。'},
    airport: { ko: "인천공항 전체·T1·T2의 출국장 공식 예상 출국객과 출국객 최다 시간, 실제 출발 운항과 집중 게이트, 현재 출국장 대기, 월별 공식 실적을 확인하세요.", en: "Official departure-hall passenger forecast and peak, physical departing flights and busiest gates, current departure-hall waits and official monthly history for all terminals, T1 and T2.", zh: "查看仁川机场整体、T1、T2的出境大厅官方预计人数与高峰、实际出发航班与集中登机口、当前出境区等候，以及月度官方实绩。", ja: "仁川空港全体・T1・T2の出国場公式予想旅客とピーク、実出発便と集中ゲート、現在の出国場待ち、月次公式実績を確認できます。" },
    predictions: { ko: "서울시 공식 예측으로 앞으로 가장 붐빌 시간을 확인하고, 명동·홍대·성수·이태원의 내일 인구 흐름 참고 예상과 최근 28일 관측 기록이 얼마나 쌓였는지 함께 보세요.", en: "See the busiest hour ahead in Seoul's official forecast, KORETAIL's reference outlook for tomorrow in Myeongdong, Hongdae, Seongsu and Itaewon, and how much of the last 28 days is actually on record.", zh: "通过首尔市官方预测查看未来最拥挤的时段，并了解明洞、弘大、圣水、梨泰院明日人口趋势的参考预测，以及最近28天观测记录的累积情况。", ja: "ソウル市公式予測で今後最も混雑する時間を確認し、明洞・弘大・聖水・梨泰院の明日の人口の流れの参考予測と、直近28日の観測記録の蓄積状況を合わせて確認できます。" },
    forecast: { ko: "각 지표가 무엇을 뜻하는지, 높으면 어떤 상황인지, 어떤 공식 자료에서 왔는지를 설명과 함께 확인하세요. T1·T2 비중과 지역 외국인 생활인구 흐름을 포함합니다.", en: "Every figure with what it means, what a high value indicates and which official record it came from — including T1/T2 share and area foreign-population history.", zh: "每个指标都附含义、数值偏高时的情况与官方出处说明，包含T1/T2占比与各地区外国人生活人口趋势。", ja: "各指標の意味・高いときの状況・出典を説明付きで確認できます。T1・T2の比率とエリア別外国人生活人口の推移を含みます。" },
    business: { ko: "인천공항 흐름과 업종별 점검 목록을 확인하세요. 일반 운영 안내이며 매출이나 방문객 수를 예측하지 않습니다.", en: "Review Incheon Airport flows and industry checklists. General operating guidance, not a sales or visitor forecast.", zh: "按航站楼查看仁川机场客流与各业态检查清单，并确认资料基准时间。此为一般运营指南，不预测销售额或访客人数。", ja: "仁川空港の動向と業種別チェックリストを確認できます。一般的な運営案内であり、売上や来訪者数の予測ではありません。" },
    about: { ko: "코리테일(KORETAIL)은 공항 근무자와 여행객을 위한 인천국제공항(ICN) 정보 서비스입니다. 출국장 대기시간의 관측 시각과 여객 예보, 월별 실적을 구분하는 법과 출처를 안내합니다.", en: "KORETAIL is a guide to Incheon International Airport (ICN) for airport staff and travelers. Learn how checkpoint observations, passenger forecasts and monthly traffic figures differ.", zh: "介绍 KORETAIL 是什么、面向哪些人、使用哪些官方数据，以及实时、预测与历史数据的区别。", ja: "KORETAIL とは何か、誰のためのサービスか、どの公式データを使うか、リアルタイム・予測・過去データの違いを説明します。" },
    more: { ko: "KORETAIL의 데이터 출처, 무료·키 필요 여부, Demo·공식 이력 구분, 예측 방법론과 데이터 상태를 확인하세요.", en: "Review KORETAIL data sources, access conditions, Demo/official-history labels, methodology and data health.", zh: "查看 KORETAIL 使用的数据来源、各来源是否免费或需要密钥、演示数据与官方历史记录的区分方式，以及预测方法论与当前数据状态。", ja: "KORETAILのデータ出典、接続条件、デモ・公式履歴の区別、方法論、データ状況を確認できます。" },
  };
  return descriptions[slug as Exclude<SeoSlug, keyof typeof names | "tourism-desk">][locale];
}

/**
 * Slugs that serve the same page as the locale home. Since PR #357 the home
 * renders the airport glance, so /{lang}/airport-glance names /{lang} as its
 * canonical, shares the home's hreflang cluster and is left out of the
 * sitemap. Home navigation also uses the locale root; the alias remains
 * accessible with the same canonical and without an added redirect.
 */
export const homeEquivalentSlugs: readonly SeoSlug[] = ["airport-glance"];
export function canonicalSlug(slug?: SeoSlug): SeoSlug | undefined {
  return slug && homeEquivalentSlugs.includes(slug) ? undefined : slug;
}

export function seoPath(locale: SeoLocale, slug?: SeoSlug, tourismArea: TourismDeskArea = "myeongdong") {
  if (!slug) return `/${locale}`;
  return slug === "tourism-desk"
    ? `/${locale}/tourism-desk/${tourismArea}`
    : `/${locale}/${slug}`;
}

export function buildMetadata(locale: SeoLocale, requestedSlug?: SeoSlug, tourismArea: TourismDeskArea = "myeongdong"): Metadata {
  const slug = canonicalSlug(requestedSlug);
  const path = seoPath(locale, slug, tourismArea);
  const equivalents = Object.fromEntries(seoLocales.map((language) => [
    language === "zh" ? "zh-CN" : language === "ja" ? "ja-JP" : language === "ko" ? "ko-KR" : "en",
    seoPath(language, slug, tourismArea),
  ]));
  const title = pageTitle(locale, slug, tourismArea);
  const description = pageDescription(locale, slug, tourismArea);
  // Preserve the approved Korean card; English routes must not advertise Korean copy.
  const localizedShareDescription = locale === "en" ? pageDescription("en") : shareDescription;
  return {
    title,
    description,
    alternates: { canonical: path, languages: { ...equivalents, "x-default": seoPath("en", slug, tourismArea) } },
    openGraph: {
      title: "KORETAIL", description: localizedShareDescription, url: path, siteName: locale === "ko" ? "코리테일 KORETAIL" : "KORETAIL", type: "website",
      locale: locale === "ko" ? "ko_KR" : locale === "zh" ? "zh_CN" : locale === "ja" ? "ja_JP" : "en_US",
      images: [socialImage],
    },
    twitter: { card: "summary", title: "KORETAIL", description: localizedShareDescription, images: [socialImage.url] },
  };
}

const breadcrumbHome = { ko: "홈", en: "Home", zh: "首页", ja: "ホーム" } as const;

/**
 * Per-page structured data, rendered server-side by the route files. A
 * `WebPage` carries the page's own title/description and language, and a
 * `BreadcrumbList` gives crawlers the locale-home → page relationship the
 * client-side navigation otherwise hides. Nothing here is fetched at runtime.
 */
export function pageStructuredData(locale: SeoLocale, requestedSlug?: SeoSlug, tourismArea: TourismDeskArea = "myeongdong"): Record<string, unknown>[] {
  const slug = canonicalSlug(requestedSlug);
  const path = seoPath(locale, slug, tourismArea);
  const url = `${siteOrigin}${path}`;
  const inLanguage = locale === "ko" ? "ko-KR" : locale === "zh" ? "zh-CN" : locale === "ja" ? "ja-JP" : "en";
  // Only list links present in the rendered Korean documents. Keep filters
  // and entry-state parameters out of the public page relationships.
  const relatedPaths = locale !== "ko" ? [] : slug === "about"
    ? ["/service-guide", "/ko", "/ko/airport", ...airportTravelGuidePaths]
    : !slug ? ["/service-guide", "/ko/about", "/ko/airport"] : [];
  const webPage = {
    ...(relatedPaths.length ? { relatedLink: relatedPaths.map(path => siteOrigin + path) } : {}),
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": url,
    url,
    name: pageTitle(locale, slug, tourismArea),
    description: pageDescription(locale, slug, tourismArea),
    inLanguage,
    publisher: { "@id": `${siteOrigin}/#publisher` },
    ...(slug === "about" ? { mainEntity: { "@id": `${siteOrigin}/#website` } } : {}),
    isPartOf: { "@type": "WebSite", "@id": `${siteOrigin}/#website`, name: "KORETAIL", url: siteOrigin },
  };
  const items: Array<{ "@type": "ListItem"; position: number; name: string; item: string }> = [
    { "@type": "ListItem", position: 1, name: breadcrumbHome[locale], item: `${siteOrigin}/${locale}` },
  ];
  if (slug) items.push({ "@type": "ListItem", position: 2, name: pageTitle(locale, slug, tourismArea).replace(/\s*\|\s*KORETAIL$/, ""), item: url });
  const breadcrumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items };
  return [webPage, breadcrumbs];
}
