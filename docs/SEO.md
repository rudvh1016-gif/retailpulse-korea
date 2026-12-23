# SEO Production Contract

`NEXT_PUBLIC_SITE_ORIGIN` is the only canonical origin. Production validation rejects chatgpt.site and localhost. Sitemap, robots, canonical, hreflang, Open Graph, X metadata and JSON-LD derive from the same origin.

Locale routes are `/ko`, `/en`, `/zh`, and `/ja`; direct locale entry must not be redirected according to browser language. The server response must render `<html lang="ko|en|zh-CN|ja">` before hydration. Root `/` redirects to `/ko`.

Only meaningful home, area, airport, insights, business and methodology pages enter the sitemap. Flight rows, filter states, search queries and archived build documents are not indexable pages. Technical Work documents live under `docs/` in the repository, not under public web assets.

robots.txt disallows `/api/` except the read-only APIs pages render their content from (listed once in `lib/crawl-policy.ts`): `/api/live/summary` and `/api/live/predictions`, and since 2026-10-13 `/api/live/flights`, `/api/live/airport-months`, `/api/live/airport-days`, `/api/live/commercial-months` and `/api/live/usual`. Google renders pages and obeys robots.txt for their data requests; with those APIs blocked, the rendered page carried only the load-failure message, and Search Console reported pages such as `/ja/hongdae` and `/en/tourism-desk/*` as Soft 404 (September 2026). Those two responses carry `X-Robots-Tag: noindex`, so they are fetched for rendering but never listed as results. `npm run check:discoverability` evaluates the served robots.txt by longest-match precedence and fails if either API is blocked, if an internal API (`/api/health`, `/api/beta-signups`) becomes crawlable, or if the tag is missing; `tests/discoverability.test.mjs` holds every other API route in this build to the same rule.

After the custom domain is connected: verify apex/www redirect, submit `/sitemap.xml` to Google Search Console and Bing Webmaster, inspect four locale pages, and monitor indexed pages, impressions, CTR, landing pages and Core Web Vitals.

### 2026-10-13 Airport glance home

PR #357 made `/{lang}` render the airport glance, so `/{lang}/airport-glance` served the same page under a second self-canonical URL, both in the sitemap, while `/{lang}` kept the retired role-and-area briefing title. Now `/{lang}/airport-glance` names `/{lang}` as canonical, shares its hreflang cluster and structured data, and is not in the sitemap (68 → 64 URLs); the home uses the approved glance title and description; the menu still links to the glance URL. Site structured data is `WebSite` only (`WebApplication` needs ratings or reviews this site does not have).

The glance home draws departures, destinations and the monthly comparison from `/api/live/flights` and `/api/live/airport-months`; the airport page's day comparison reads `/api/live/airport-days`; consumption and store pages use `/api/live/commercial-months` and `/api/live/usual`. Blocked, Google's rendered home showed those tiles as "no verified data", the September Soft 404 pattern. They are now crawlable with `X-Robots-Tag: noindex`. Free-tier cost bound: one uncached Worker request per crawler render; flights reads at most 1,201 D1 rows, airport-months and airport-days at most 63, the other two well under 100. Even if each of the 12 flight-backed URLs (`/{lang}`, `/{lang}/airport-glance`, `/{lang}/airport`) were rendered twice a day, with flights (1,202), airport-months (63) and two airport-days reads (126) each time, that is about 33,400 rows/day against the 5,000,000-row D1 Free daily read limit (0.7%). `/api/live/duty-free-exchange` (a header widget) stays blocked.

Evidence comes from `scripts/seo-live-audit.mjs`, run by the manual Production Site Smoke against the public origin (status, canonical, hreflang, robots, JSON-LD, and whether the server HTML names sources, dates and observed/forecast labels). Search Console access is not available to the agent: after deploy, the owner should inspect `/ko`, `/en/airport` and `/ja/consumption` with URL Inspection → Test live URL and resubmit `/sitemap.xml`.

### 2026-09-23 Draft review

The two content API exceptions are anchored to the exact endpoint or its query string; similarly prefixed and nested endpoints remain blocked. No page metadata, sitemap, API query, cache policy or visible UI changes. Staging still blocks the entire site.

Official guidance reviewed: [JavaScript rendering](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), [resource blocking](https://developers.google.com/search/docs/crawling-indexing/robots/intro), and [noindex response headers](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag). Browser regression tests replay all four reported URLs with robots-aware fixture responses. This proves the rendering boundary locally, not recovery of Google's live index. After an individually approved release, inspect all four URLs in Search Console and request validation.

### 2026-10-20 Preparation data rendering / AI search boundary

The new preparation screen reads verified Japanese numeric allowance updates and
source-check status from `/api/airport/allowance-status`. Blocking that request
left a rendering crawler with the static snapshot instead of the same stored
values shown to a visitor. Only this exact read-only endpoint (and query strings)
is now crawlable; all success, missing-storage and failure responses carry
`X-Robots-Tag: noindex`. Sibling/internal APIs stay blocked. The bounded read is
at most 24 stored observations plus one keyed Japanese numeric row, with no
provider requests or writes. Staging still disallows all crawling and returns
an empty sitemap.

This removes a rendering obstacle, not a promise of indexing or AI citations.
The existing source links, review dates, applicable traveller conditions,
canonical URLs and WebPage structured data remain the evidence boundary; no
fabricated freshness, rating or special AI-ranking markup was added. Google
states that its existing SEO fundamentals also apply to AI features and that
no special AI schema is required. Recheck the deployed preparation page in
Search Console; live indexing and third-party answer inclusion are unverified.

Official references checked 2026-10-20:
- https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- https://developers.google.com/search/docs/appearance/ai-features

### 2026-10-20 Naver / sitemap truth follow-up (separate release)

Read-only production inspection at 15:05 UTC (2026-10-21 00:05 KST), build
`7c9aef7e7f7d79a143957c777e70f1ee9ac30d72`, confirmed `/ko` has a Naver
verification meta tag, index/follow, an absolute canonical and all four locale
alternates. `robots.txt` permits public pages and declares the production sitemap;
the sitemap contained 64 canonical URLs. This proves technical presence, **not**
completed Search Advisor ownership verification, submission, indexing or ranking.
The available Search Advisor browser was signed out. Its account reports and
submission results remain unverified until authenticated owner access is available.

The sitemap previously labelled dynamic pages with the current KST day even when
a collection was unchanged, stale or failed. Omit optional `lastModified` until a
persisted, page-specific significant-content-change timestamp is available. Do not
substitute build/request time or a collection schedule. Canonical URL coverage,
locale alternates and staging's empty sitemap/noindex remain unchanged. No new
crawler, scheduler, paid service, IndexNow submissions or content API reads added.

Validation: 36 discoverability/home-canonical/tourism-routing tests passed locally.
Production submission/index recovery requires post-deployment account evidence.

Official guidance reviewed 2026-10-20:
- https://searchadvisor.naver.com/guide/seo-basic-robots
- https://searchadvisor.naver.com/guide/markup-structure
- https://searchadvisor.naver.com/guide/seo-advanced-javascript
- https://searchadvisor.naver.com/guide/faq-start-register
- https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap

After this separate change is approved and deployed: confirm `/sitemap.xml` omits
unsupported lastmod values; use Search Advisor's verified `koretaildata.com`
property to inspect collection/index reports and existing sitemap submission
before making another submission. Keep staging blocked. Never report guaranteed
Naver positions or AI-answer citations.

### 2026-10-21 Public airport rendering dependencies

The airport home, country-flow and preparation screens also read stored public
data from `/api/airport/calendar` and `/api/live/airport-passenger-stats`. Both
were outside the rendering allowlist even though their consumers were public
sitemap pages. The crawl contract now permits only each exact endpoint and its
query form, using the existing anchored rules. Calendar responses and every
passenger-statistics response, including invalid selection, carry
`X-Robots-Tag: noindex`; response status, payload and cache behavior are unchanged.
Sibling, nested, private, administrative and all other unlisted API paths remain
blocked. Staging still blocks all crawling.

These are existing read-only routes: calendar reads at most two stored rows and
monthly passenger statistics at most four. Neither invokes a provider or writes
storage. This is a bound on each read, not measured traffic or a free-tier
capacity guarantee. No WAF, CSP, authentication, paid service, scheduler or UI
change is part of this correction. Deployment and actual crawler retrieval must
be verified separately; this does not promise indexing, ranking or AI citations.

Official guidance checked 2026-10-21:
- https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- https://searchadvisor.naver.com/guide/seo-basic-robots
- https://developers.openai.com/api/docs/bots

`OAI-SearchBot` is for ChatGPT search; `GPTBot` training permission is independent.
The existing wildcard policy already permits public pages. No extra bot-specific
permission or special AI markup is needed for this rendering correction.

### 2026-11-07 Shopping report discovery

Read-only production inspection found `/shopping-report/` serving the published
Korean report without a canonical or social-preview metadata, and absent from
`/sitemap.xml`. The report now declares its trailing-slash canonical, reuses its
existing title/description and approved KORETAIL image for link previews, and has
one sitemap entry. It has no translated counterparts and no verified modification
timestamp, so no language alternates or `lastmod` are invented.

This metadata-only change leaves the report body, scripts, source data, restrictive
CSP, consent and analytics unchanged. The report still sends no analytics and is
not included in GA page-view totals. Better discovery and previews are intended;
search indexing, rankings, click-through rate and traffic improvement require
later evidence and are not guaranteed by this correction.

### 2026-12-19 코리테일 검색과 공유

- 한국어 홈은 `/ko`이며 첫 방문과 확인 가능한 검색·외부 링크 재방문에 소개를 먼저 보여 준다. 상세 주소에서는 원래 URL과 선택을 유지하며 간단한 소개부터 연다. 소개의 대표·공유 주소는 Cloudflare가 200으로 응답하는 `https://koretaildata.com/service-guide`다. 기존 `.html` 주소는 운영에서 307로 이동하며 로컬 vinext에서만 파일 주소로 공유한다.
- 소개 페이지는 한글·영문 서비스명, 자료 기준일과 예시 구분, 출처 및 읽는 법 링크를 HTML로 제공한다. 기존 사이트와 같은 `/#website` 식별자를 쓴다. 날짜가 고정된 예시에는 Google의 `data-nosnippet`을 적용한다. 공항 가이드 두 곳은 각자의 제목과 URL로 공유한다. 단일 언어 페이지에는 번역이나 수정 시각을 추정해서 넣지 않는다.
- 게시자 로고는 `/icon-512-20261216.png`를 유지한다. 사이트 대표 이미지와 Open Graph·X 카드에는 코리를 중앙에 배치한 `/og-kori-20261222.png`(1200×600)를 쓴다. 브라우저용 아이콘은 같은 디자인의 192px PNG와 기존 ICO·SVG를 유지한다. 네이버와 구글이 선택하는 아이콘·본문 썸네일과 캐시 갱신 시점은 각 플랫폼이 결정한다.
- 배포 후 `npm run check:discoverability -- --origin=https://koretaildata.com`으로 대표 주소, 공유 이미지, 사이트맵과 검색 및 미리보기 로봇 규칙을 점검한다. 로봇 규칙 검사는 방화벽 통과나 실제 수집을 입증하지 않는다. 기존 API 접근 제한과 학습용 로봇 정책을 바꾸지 않는다.
- 네이버 서치어드바이저와 Google Search Console의 소유자 화면에서 `/sitemap.xml`의 마지막 수집 결과, `/ko`, `/ko/about`, `/service-guide`의 색인 및 대표 URL을 확인한다. ‘코리테일’과 ‘koretail’의 실제 노출수는 검색어 보고서에서 확인한다. 미리보기 표시는 플랫폼 캐시와 앱 지원에 따라 달라지며, 추천이나 AI 인용을 보장하지 않는다.

### 변경된 주소만 알리는 IndexNow

자동 운영 배포에서만, 검토한 최종 main 커밋 본문 끝에 빈 줄로 분리한 Git 트레일러 한 줄을 넣어 요청한다. 예를 들어 소개 페이지를 새로 공개할 때는 `IndexNow: /service-guide`로 적는다. 실제로 바뀐 한국어 대표 경로만 공백으로 구분해 최대 10개까지 명시한다. 기본값은 전송하지 않음이다. 수동 배포·재실행·스테이징에는 적용되지 않는다.

배포 스크립트는 해당 빌드의 정적 자산에만 임의의 확인 파일을 생성한다. 확인 경로와 내용은 기록하거나 공유하지 않는다. 배포된 빌드, 확인 파일, 사이트맵이 일치할 때 [공식 공통 엔드포인트](https://www.indexnow.org/documentation)에 한 번만 전송한다. [참여 검색엔진](https://www.indexnow.org/faq)에는 네이버와 Bing이 포함된다. 별도 정기 작업이나 DB 접근은 없다. 배포 직후 이전 버전이나 전파 지연이 관측되면 공개 주소의 GET 확인만 3초, 7초 후에 추가로 수행한다. 하나의 일괄 POST를 보낸 뒤에는 자동 재전송하지 않는다. 검증 단계의 성공·실패와 HTTP 상태만 기록하며 확인 파일명과 값은 기록하지 않는다.

Deploy Cloudflare의 `IndexNow HTTP` 결과에서 200은 접수, 202는 검증 대기다. 그 외 응답이나 확인 실패는 로그 경고로 남기며 배포를 중단하지 않는다. 접수는 색인이나 노출을 보장하지 않는다. Google은 별도로 Search Console에서 확인한다.

### 2026-12-20 Google 검색과 코리테일 자료 출처

- 한국어·영어 홈과 소개는 코리테일(KORETAIL)의 용도와 인천공항을 명시한다. 소개 페이지는 제공이 끝난 정보와 관측값·예보·월별 실적을 구분한다. 터미널별 대기시간과 월별 통계의 원문 링크는 해당 가이드에서 관리한다.
- 서비스 소개와 앱에서 동일한 사이트 및 발행자 식별자, 이름, 로고를 쓴다. 인천국제공항(ICN)은 서비스가 다루는 대상이다. 발행자와 구분한다. 운영 앱의 메뉴와 공지, 공유 링크는 중간 리디렉션 없이 사이트맵의 /service-guide로 연결한다. 로컬 HTTP에서만 파일 경로를 사용한다.
- /llms.txt는 이미 공개된 자료를 찾아볼 수 있는 보조 목차다. 외부 도구가 이 파일을 읽는다고 전제하지 않는다. 검색에 필요한 설명과 링크는 HTML에도 둔다. 이 파일은 사이트맵 제출이나 색인 요청을 대신하지 않는다.
- 배포 뒤 Search Console 도메인 속성에서 사이트맵의 마지막 읽기와 오류를 확인한다. URL 검사에서 /service-guide, /ko/about, /ko, /en/about, /en 순으로 선언된 표준 URL과 Google 선택 URL을 대조한다. 특히 /ko는 첫 방문에 소개로 이동하므로 실제 렌더링 결과도 확인한다. 필요하면 변경한 표준 URL의 색인을 요청한다. 별칭, 필터 주소, API는 요청하지 않는다.
- [Google 재크롤링 안내](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl)와 [중복 URL 통합](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)을 따른다. 색인과 검색 순위는 해당 보고서에서 별도로 확인한다.

### 정적 서비스 소개의 실제 수정일

2026년 12월 20일 정적 소개에 서비스 범위와 자료 출처를 보완하고, 대표 주소로 이어지는 링크를 정리했다. 해당 문서의 변경 근거는 ff39576과 cccc911이다. 사이트맵에서 /service-guide에만 이 날짜를 기록한다. 화면에 표시하는 12월 16일 예시 수치의 기준일과 구분한다. 다른 페이지에는 일괄 적용하지 않는다.

소개 본문이나 주요 링크를 실질적으로 바꿀 때는 app/sitemap.ts의 날짜와 tests/discoverability.test.mjs의 근거를 함께 검토한다. 변경일을 확인할 수 없으면 날짜를 생략한다. 배포, 요청, 수집 또는 단순 스타일 변경만으로 날짜를 갱신하지 않는다.
