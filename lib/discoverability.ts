import { airportOnlyDestination } from "../app/airport-only-routes";
/**
 * Can a customer find this site at all?
 *
 * The problem this solves
 * ──────────────────────
 * Everything KORETAIL publishes is worth nothing to a reader who never
 * arrives, and almost every reader arrives from a search engine. Yet on
 * 2026-09-15 an audit found that not one check anywhere — unit, e2e, smoke or
 * health — ever fetched the live `/robots.txt` or `/sitemap.xml`. The SEO
 * tests in tests/rendered-html.test.mjs assert on the TEXT OF THE SOURCE FILE
 * (`assert.match(robots, /sitemap:/)`): they prove `app/robots.ts` mentions a
 * sitemap, not that the production edge serves one.
 *
 * That gap hides a silent, catastrophic failure. `app/robots.ts` answers
 * `Disallow: /` and `app/sitemap.ts` answers an empty list whenever
 * `RPK_DEPLOYMENT_STAGE === "staging"`, and `deploy-cloudflare.yml` takes that
 * value from `inputs.stage || 'production'`. One dispatch with the wrong input
 * de-indexes the entire site from Google and Naver. Every page would still
 * answer 200, every existing check would still pass, the visual check would
 * still photograph a perfect screen — and over the following weeks the traffic
 * would go to zero with nothing to point at. Recovery from a de-indexing takes
 * far longer than causing one.
 *
 * So this is the read-only, secret-free counterpart to site-smoke.yml for the
 * one surface nobody was watching: the surface search engines read.
 *
 * Derived, not restated
 * ─────────────────────
 * The expected page inventory is imported from `app/seo-config.ts` — the same
 * module the site builds its own metadata from. Adding a page to
 * `standaloneSeoSlugs` therefore makes this check demand that page live,
 * automatically. A hardcoded list here would have become wrong the first time
 * someone added a route, which is how the checks above became decorative.
 *
 * Nothing here writes anything, sends anything, or needs a credential.
 */
import {
  airportTravelGuidePaths,
  canonicalSlug,
  seoLocales,
  seoPath,
  standaloneSeoSlugs,
  pageTitle,
  pageDescription,
  type SeoLocale,
  type SeoSlug,
} from "../app/seo-config";
import { CONTENT_API_ROBOTS_TAG, crawlableContentApis } from "./crawl-policy";
import { coldSummaryMonth } from "./summary-cold-month";

/**
 * Roughly how wide a string renders, in half-width units.
 *
 * A search result truncates a description by PIXELS, not by characters, and a
 * Chinese, Japanese or Korean character carries about twice the width — and
 * far more meaning — than a Latin one. Counting `.length` would call a
 * perfectly full 47-character Chinese description "too short" while passing a
 * 60-character English one that says less. This is the comparison that treats
 * the four locales fairly.
 */
export function snippetWidth(text: string): number {
  const wide = /[\u1100-\u11FF\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60]/;
  return [...text].reduce((total, character) => total + (wide.test(character) ? 2 : 1), 0);
}

/** Below this, a search engine tends to write its own snippet instead. */
export const MINIMUM_SNIPPET_WIDTH = 80;

/**
 * The `lang` a document must declare, which is NOT its hreflang tag.
 *
 * Caught by this check's own first run against Production: it expected
 * `ko-KR`/`ja-JP` and six pages "failed" while the live site was correct.
 * hreflang identifies a translation for a REGION and uses `ko-KR`; the
 * document's own `lang` states the language it is written in, and `ko` is
 * both valid and what this site serves. docs/SEO.md fixes the contract as
 * `ko | en | zh-CN | ja`, `app/layout.tsx` enforces it in
 * `supportedDocumentLanguages`, and `app/retailpulse-app.tsx` applies it on
 * navigation. tests/discoverability.test.mjs holds this map against both of
 * those files, so it cannot drift from them in silence.
 */
export const DOCUMENT_LANGUAGE: Record<SeoLocale, string> = { ko: "ko", en: "en", zh: "zh-CN", ja: "ja" };

/** The hreflang tag for the same locale — a different thing, for a different job. */
export const HREFLANG_TAG: Record<SeoLocale, string> = { ko: "ko-KR", en: "en", zh: "zh-CN", ja: "ja-JP" };

/**
 * Text as a reader sees it, not as the HTML spells it.
 *
 * `pageTitle("en")` contains an ampersand, which is served as `&amp;`. The
 * first Production run reported `/en` as "serving metadata from a different
 * build" for exactly that reason — comparing a decoded string against an
 * encoded one. Only the five characters HTML must escape, plus numeric
 * references, ever appear here.
 */
export function decodeHtmlText(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/**
 * Whether robots.txt lets a crawler fetch `path`, decided the way Google and
 * RFC 9309 decide it rather than by spotting a line.
 *
 * The group for the named agent applies if one exists, otherwise the `*`
 * group. Within it the rule with the LONGEST matching path wins, and `Allow`
 * wins a tie; `*` matches any run of characters and a trailing `$` anchors
 * the end. Matching is by prefix, so a rule for `/api/live/summary` also
 * covers `/api/live/summary?date=…`.
 *
 * This exists because the old check looked for the line `Disallow: /api/`
 * and passed — while that line was the reason Googlebot could not render a
 * single page (see lib/crawl-policy.ts). A presence test cannot tell a rule
 * that protects the site from one that blinds the crawler; evaluating it can.
 */
export function robotsAllows(robotsTxt: string, path: string, agent = "googlebot"): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; pattern: string }[] }[] = [];
  let current: (typeof groups)[number] | null = null;
  let collectingAgents = false;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!match) continue;
    const field = match[1].toLowerCase();
    const value = match[2].trim();
    if (field === "user-agent") {
      if (!current || !collectingAgents) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      collectingAgents = true;
    } else if ((field === "allow" || field === "disallow") && current) {
      collectingAgents = false;
      // An empty Disallow permits everything; it is not a rule that matches.
      if (value) current.rules.push({ allow: field === "allow", pattern: value });
    } else {
      collectingAgents = false;
    }
  }
  const token = agent.toLowerCase();
  const specific = groups.filter((entry) => entry.agents.includes(token));
  const applicable = specific.length ? specific : groups.filter((entry) => entry.agents.includes("*"));

  let best: { allow: boolean; length: number } | null = null;
  for (const rule of applicable.flatMap(group => group.rules)) {
    const anchored = rule.pattern.endsWith("$");
    const body = anchored ? rule.pattern.slice(0, -1) : rule.pattern;
    const source = body.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    if (!new RegExp(`^${source}${anchored ? "$" : ""}`).test(path)) continue;
    const length = rule.pattern.length;
    if (!best || length > best.length || (length === best.length && rule.allow && !best.allow)) {
      best = { allow: rule.allow, length };
    }
  }
  return best ? best.allow : true;
}

/**
 * Paths no crawler has any business fetching. Two are enough to prove the
 * blanket `/api/` rule still holds under the content-API exceptions: a write
 * endpoint and an operational read.
 */
const INTERNAL_API_PROBES = ["/api/beta-signups", "/api/health"] as const;

const TIMEOUT_MS = 20_000;
const SHARE_LOGO_PATH = "/kori-share-20261220.png";

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

export interface DiscoverabilityReport {
  origin: string;
  checks: Check[];
  notes: Record<string, unknown>[];
  failed: Check[];
  ok: boolean;
}

/**
 * `fetch` is a parameter, not a global, so tests/discoverability.test.mjs can
 * serve a deliberately de-indexed site to this exact code and prove the check
 * fails on it. A checker nobody has ever watched fail is a checker nobody
 * knows works — which is how the source-text SEO assertions this file
 * complements passed for months without verifying anything live.
 */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

interface Context {
  origin: string;
  fetch: Fetcher;
  checks: Check[];
  notes: Record<string, unknown>[];
}

function check(context: Context, name: string, ok: boolean, detail: string): boolean {
  context.checks.push({ name, ok, detail });
  return ok;
}

function note(context: Context, payload: Record<string, unknown>): void {
  context.notes.push(payload);
}

async function get(context: Context, url: string, redirect: RequestRedirect = "follow") {
  const response = await context.fetch(url, { redirect, signal: AbortSignal.timeout(TIMEOUT_MS) });
  return { response, body: await response.text() };
}

/** Static Korean documents plus the application routes derived from seo-config. */
function expectedPaths(): string[] {
  return ["/service-guide", "/shopping-report/", ...airportTravelGuidePaths, ...seoLocales.flatMap((locale) => [
    seoPath(locale),
    ...standaloneSeoSlugs.filter((slug) => canonicalSlug(slug as SeoSlug) === slug && !airportOnlyDestination(locale, slug)).map((slug) => seoPath(locale, slug as SeoSlug)),
  ])];
}

function attribute(html: string, pattern: RegExp): string | null {
  return html.match(pattern)?.[1] ?? null;
}

/**
 * robots.txt is the single switch that decides whether any of this matters.
 *
 * A blanket `Disallow: /` under `User-agent: *` is the staging answer. Seeing
 * it on the production origin is the one failure in this file that costs
 * months, so it is checked first and stated plainly.
 */
async function checkRobots(context: Context): Promise<void> {
  const { origin } = context;
  const { response, body } = await get(context, `${origin}/robots.txt`);
  if (!check(context, "robots.txt is served", response.status === 200, `status ${response.status}`)) return;
  note(context, { robotsTxt: body.trim().slice(0, 400) });

  const lines = body.split(/\r?\n/).map((line) => line.trim());
  // A training-only opt-out must not be misreported as a search outage.
  const rootAllowed = robotsAllows(body, "/", "*");
  check(context,
    "crawling is allowed (no blanket Disallow: /)",
    rootAllowed,
    rootAllowed ? "the wildcard group permits the root" : "the wildcard group blocks the root",
  );
  const agents = ["Googlebot", "Yeti", "bingbot", "OAI-SearchBot", "PerplexityBot", "Claude-SearchBot",
    "facebookexternalhit", "meta-externalfetcher", "Twitterbot"];
  const logos = [SHARE_LOGO_PATH, "/icon-512-20261216.png", "/icon-192-20261216.png", "/favicon-20261216.ico", "/favicon-20261216.svg", "/favicon.ico"];
  const paths = ["/", ...expectedPaths(), ...logos];
  for (const agent of agents) {
    const blocked = paths.filter(path => !robotsAllows(body, path, agent));
    check(context, `robots.txt allows ${agent} to fetch public pages`, blocked.length === 0,
      blocked.length ? blocked.map(path => `${agent} ${path}`).join(", ") : `${paths.length} paths allowed`);
  }
  const blockedIcons = logos.filter(path => !robotsAllows(body, path, "Googlebot-Image"));
  check(context, "robots.txt allows Googlebot-Image to fetch the logo and favicons",
    blockedIcons.length === 0, blockedIcons.map(path => `Googlebot-Image ${path}`).join(", "));
  const declaredSitemap = lines.find((line) => /^sitemap:/i.test(line))?.slice("sitemap:".length).trim() ?? "";
  check(context,
    "robots.txt points at this origin's sitemap",
    declaredSitemap === `${origin}/sitemap.xml`,
    `declared ${declaredSitemap || "nothing"}`,
  );
  const crawlableInternal = INTERNAL_API_PROBES.filter((path) => robotsAllows(body, path));
  check(context,
    "the internal API stays uncrawled",
    crawlableInternal.length === 0,
    crawlableInternal.length ? `crawlable: ${crawlableInternal.join(", ")}` : `blocked: ${INTERNAL_API_PROBES.join(", ")}`,
  );
  // The pages render their main content from these. Blocked, Googlebot sees
  // only the load-failure message and reports the page as Soft 404.
  const blockedContent = crawlableContentApis.filter((path) => !robotsAllows(body, `${path}?probe=1`));
  check(context,
    "the data every page renders with is crawlable",
    blockedContent.length === 0,
    blockedContent.length ? `blocked for Googlebot: ${blockedContent.join(", ")} — pages render as the load-failure message` : `allowed: ${crawlableContentApis.join(", ")}`,
  );
}

/**
 * A content API a crawler may fetch must still never appear as a search
 * result of its own; `X-Robots-Tag: noindex` is what keeps it out.
 *
 * Only the header is read. The status is not judged here — a degraded 200 or
 * a 503 still has to carry the tag, because either can be what the crawler
 * happens to fetch.
 */
async function checkContentApisStayUnlisted(context: Context): Promise<void> {
  const { origin } = context;
  // This runs minutes after a deploy, while the edge may still hold a response
  // the previous build produced (summary: max-age 60 + stale-while-revalidate
  // 300). A key nobody has used gives a read of what THIS build emits, at the
  // cost of one uncached read. The summary key is built from `month`, a real
  // parameter, because the gateway drops every query the route does not read
  // (worker/summary-cache-key.ts); predictions still key on the full query.
  const probe = `discoverability=${Date.now()}`;
  const probes: Record<string, string> = {
    "/api/live/summary": `/api/live/summary?month=${coldSummaryMonth(Date.now())}`,
    "/api/live/predictions": `/api/live/predictions?area=myeongdong&${probe}`,
    "/api/live/flights": `/api/live/flights?${probe}`,
    "/api/live/airport-months": `/api/live/airport-months?${probe}`,
    "/api/live/airport-days": `/api/live/airport-days?${probe}`,
    "/api/live/commercial-months": `/api/live/commercial-months?area=myeongdong&${probe}`,
    "/api/live/usual": `/api/live/usual?area=myeongdong&${probe}`,
  };
  for (const path of crawlableContentApis) {
    const response = await context.fetch(`${origin}${probes[path] ?? path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    await response.arrayBuffer();
    const tag = response.headers.get("x-robots-tag") ?? "";
    check(context,
      `${path} is kept out of the index`,
      tag.toLowerCase().split(/\s*,\s*/).includes(CONTENT_API_ROBOTS_TAG),
      `status ${response.status}; x-robots-tag: ${tag || "absent"}`,
    );
  }
}

/**
 * The sitemap is how a crawler discovers pages that client-side navigation
 * hides. An empty or short one is not a cosmetic problem: the pages missing
 * from it are pages no reader will be sent to.
 */
async function checkSitemap(context: Context): Promise<string[]> {
  const { origin } = context;
  const { response, body } = await get(context, `${origin}/sitemap.xml`);
  if (!check(context, "sitemap.xml is served", response.status === 200, `status ${response.status}`)) return [];
  check(context,
    "sitemap.xml is served as XML",
    (response.headers.get("content-type") ?? "").includes("xml"),
    `content-type ${response.headers.get("content-type")}`,
  );

  const urls = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].trim());
  const expected = expectedPaths().map((path) => `${origin}${path}`);
  note(context, { sitemap: { listed: urls.length, expected: expected.length } });

  check(context, "sitemap.xml is not empty", urls.length > 0, `${urls.length} URLs — an empty sitemap is the staging answer`);
  check(context, "sitemap URLs are unique", new Set(urls).size === urls.length, `${urls.length} entries, ${new Set(urls).size} distinct`);

  const missing = expected.filter((url) => !urls.includes(url));
  check(context, "every page this build publishes is in the sitemap", missing.length === 0, missing.slice(0, 6).join(", ") || "none missing");

  const foreign = urls.filter((url) => !url.startsWith(`${origin}/`));
  check(context, "no sitemap URL points off the canonical origin", foreign.length === 0, foreign.slice(0, 3).join(", ") || "all on-origin");

  // lastmod is optional: omit it when no significant page-change timestamp is
  // proven. When present, two successful XML reads must agree per URL; never
  // require invented dates or accept a failed second read as stable omission.
  const lastmods = [...body.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((match) => match[1].trim());
  const second = await get(context, `${origin}/sitemap.xml`);
  const datesByUrl = (xml: string) => [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)]
    .map((match) => [
      match[1].match(/<loc>([^<]+)<\/loc>/)?.[1].trim() ?? null,
      match[1].match(/<lastmod>([^<]*)<\/lastmod>/)?.[1].trim() ?? null,
    ])
    .sort(([a], [b]) => (a ?? "").localeCompare(b ?? ""));
  check(context,
    "lastmod is stable between two reads",
    second.response.status === 200 && (second.response.headers.get("content-type") ?? "").includes("xml") &&
      JSON.stringify(datesByUrl(body)) === JSON.stringify(datesByUrl(second.body)),
    `${lastmods.length} dated entries; first ${lastmods[0] ?? "omitted (optional)"}; second read status ${second.response.status}`,
  );
  check(context,
    "the sitemap declares its locale alternates",
    /hreflang=/.test(body),
    "expected xhtml:link rel=alternate entries so the four locales are pooled, not competing",
  );

  return urls;
}

function checkIndexability(context: Context, label: string, response: Response, html: string): void {
  const meta = attribute(html, /<meta[^>]+name="robots"[^>]+content="([^"]+)"/i);
  const header = response.headers.get("x-robots-tag");
  check(context, `${label} is indexable`, !/\b(noindex|none)\b/i.test([meta, header].join(",")),
    `robots meta: ${meta ?? "absent"}, X-Robots-Tag: ${header ?? "absent"}`);
}

/** The first Korean visit and the native share action both lead to this static page. */
function checkServiceGuide(context: Context, response: Response, head: string): void {
  checkIndexability(context, "/service-guide", response, head);
  const canonical = attribute(head, /<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i);
  const ogUrl = attribute(head, /<meta[^>]+property="og:url"[^>]+content="([^"]+)"/i);
  const url = context.origin + "/service-guide";
  check(context, "/service-guide declares its final URL for search and sharing",
    canonical === url && ogUrl === url, `canonical ${canonical}, og:url ${ogUrl}`);

  const title = attribute(head, /<title>([^<]+)<\/title>/i);
  const ogTitle = attribute(head, /<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i);
  check(context, "/service-guide uses the Korean and English brand names in search and share titles",
    [title, ogTitle].every(text => text?.includes("코리테일") && text.includes("KORETAIL")),
    `title ${title}, og:title ${ogTitle}`);
}

/** Reuse the sitemap reads. A second image can still be chosen by a sharing client. */
function checkShareTags(context: Context, path: string, head: string): void {
  const logo = context.origin + SHARE_LOGO_PATH;
  const expected = {
    "og:image": logo, "og:image:width": "1024", "og:image:height": "512",
    "twitter:image": logo, "twitter:card": "summary_large_image",
  };
  const tags = (head.match(/<meta\b[^>]*>/gi) ?? []).map(tag => ({
    name: attribute(tag, /\s(?:property|name)=["']([^"']+)["']/i)?.toLowerCase(),
    content: attribute(tag, /\scontent=["']([^"']*)["']/i),
  }));
  const invalid = Object.entries(expected).filter(([name, value]) => {
    const matches = tags.filter(tag => tag.name === name);
    return matches.length !== 1 || matches[0].content !== value;
  }).map(([name]) => name);
  for (const tag of tags) {
    if (tag.name === "og:image:type" && tag.content !== "image/png") invalid.push(tag.name);
    if (tag.name && ["og:image:url", "og:image:secure_url", "twitter:image:src"].includes(tag.name)
      && tag.content !== logo) invalid.push(tag.name);
  }
  check(context, `${path} shares the official logo in Open Graph and Twitter summary cards`,
    invalid.length === 0, invalid.length ? `missing, duplicate or wrong: ${invalid.join(", ")}` : logo);
}

/**
 * A page in the sitemap that does not answer 200 is a page a crawler is
 * invited to and then turned away from, which costs crawl budget and trust.
 */
async function checkSitemapUrlsResolve(context: Context, urls: string[]): Promise<void> {
  const failures: string[] = [];
  for (const url of urls) {
    try {
      const response = await context.fetch(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status !== 200) failures.push(`${url} -> ${response.status}`);
      else {
        const head = (await response.text()).split(/<\/head>/i, 1)[0];
        checkShareTags(context, new URL(url).pathname, head);
        if (url === context.origin + "/service-guide") checkServiceGuide(context, response, head);
      }
    } catch (error) {
      failures.push(`${url} -> ${(error as Error).message}`);
    }
  }
  check(context,
    "every sitemap URL answers 200 without redirecting",
    failures.length === 0,
    failures.slice(0, 5).join("; ") || `${urls.length} URLs all 200`,
  );
}

/**
 * What a reader sees in the result list, and what tells a crawler which of the
 * four locale copies to show them.
 */
async function checkPageIdentity(context: Context, locale: SeoLocale, slug?: SeoSlug): Promise<void> {
  const { origin } = context;
  const path = seoPath(locale, slug);
  const label = slug ? `${path}` : `/${locale}`;
  const { response, body } = await get(context, `${origin}${path}`);
  if (!check(context, `${label} is served`, response.status === 200, `status ${response.status}`)) return;

  const expectedLang = DOCUMENT_LANGUAGE[locale];
  check(context,
    `${label} declares lang="${expectedLang}"`,
    new RegExp(`<html[^>]*\\slang="${expectedLang}"`).test(body),
    attribute(body, /<html[^>]*\slang="([^"]+)"/) ?? "no lang attribute",
  );

  checkIndexability(context, label, response, body);

  const canonical = attribute(body, /<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i);
  check(context,
    `${label} names itself as canonical`,
    canonical === `${origin}${path}`,
    `canonical ${canonical ?? "absent"}`,
  );

  const hreflangs = [...body.matchAll(/<link[^>]+rel="alternate"[^>]+hreflang="([^"]+)"/gi)].map((match) => match[1]);
  check(context,
    `${label} links its other locales`,
    [...Object.values(HREFLANG_TAG), "x-default"].every((tag) => hreflangs.includes(tag)),
    `hreflang: ${hreflangs.join(",") || "none"}`,
  );

  const title = decodeHtmlText(body.match(/<title>([^<]*)<\/title>/)?.[1] ?? "").trim();
  const description = decodeHtmlText(attribute(body, /<meta[^>]+name="description"[^>]+content="([^"]*)"/i) ?? "").trim();
  check(context, `${label} has a title`, title.length > 0, `${title.length} chars`);
  check(context, `${label} has a description`, description.length > 0, `${description.length} chars`);

  // On 2026-09-15 `/predictions` shipped a description that was a copy of its
  // own title — brand pipe included — in all four locales, so the search
  // snippet said nothing a reader could act on. It was invisible because no
  // check compared the two. This is that comparison, run against the live site.
  check(context,
    `${label} description is not a copy of the title`,
    description.length > 0 && description.replace(/\s*\|\s*KORETAIL$/, "") !== title.replace(/\s*\|\s*KORETAIL$/, ""),
    `title "${title.slice(0, 40)}…" vs description "${description.slice(0, 40)}…"`,
  );
  check(context,
    `${label} description is long enough to be a snippet`,
    snippetWidth(description) >= MINIMUM_SNIPPET_WIDTH,
    `width ${snippetWidth(description)} (${description.length} chars) — a snippet this thin gets replaced by text the search engine picks itself`,
  );
  check(context,
    `${label} serves the metadata this build declares`,
    title === pageTitle(locale, slug) && description === pageDescription(locale, slug),
    "the edge is serving metadata from a different build than this checkout",
  );

  const structured = [...body.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => { try { return JSON.parse(match[1]); } catch { return null; } });
  check(context, `${label} structured data parses`, structured.length > 0 && structured.every(Boolean), `${structured.length} blocks`);
  const types = structured.filter(Boolean).flatMap((block) => Array.isArray(block) ? block.map((entry) => entry["@type"]) : [block["@type"]]);
  check(context,
    `${label} describes itself to crawlers`,
    types.includes("WebPage") && types.includes("BreadcrumbList"),
    `@type: ${types.join(",") || "none"}`,
  );

  // Evidence, not a gate: the answer line depends on the day's official data
  // being complete, so its absence is reported rather than failed.
  const answer = [...body.matchAll(/<div class="today-answer">([\s\S]*?)<\/div>/g)]
    .map((match) => decodeHtmlText(match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()))[0] ?? null;
  note(context, { page: label, title, descriptionChars: description.length, structuredTypes: types, todayAnswer: answer });
}

/** Verify the served bytes independently of the metadata and refuse redirects. */
async function checkShareLogo(context: Context): Promise<void> {
  const response = await context.fetch(context.origin + SHARE_LOGO_PATH, {
    redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const bytes = Buffer.from(await response.arrayBuffer());
  // PNG signature, 13-byte IHDR, big-endian dimensions and the closing IEND.
  const png = bytes.length > 45 && bytes.subarray(0, 16).toString("hex") === "89504e470d0a1a0a0000000d49484452"
    && bytes.subarray(-12).toString("hex") === "0000000049454e44ae426082";
  const size = png ? `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}` : "invalid PNG";
  check(context, "the official logo loads as a 1024x512 PNG",
    response.status === 200 && type === "image/png" && size === "1024x512",
    `${response.status}; ${type}; ${bytes.length}B; ${size}`);
}

/** One address per page. Two addresses for one page split its ranking. */
async function checkEntryRedirect(context: Context): Promise<void> {
  const { origin } = context;
  const response = await context.fetch(`${origin}/`, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  const location = response.headers.get("location") ?? "";
  check(context,
    "the bare origin sends readers to one locale",
    [301, 302, 307, 308].includes(response.status) && /\/ko\/?$/.test(location),
    `status ${response.status} -> ${location || "no Location"}`,
  );
}

async function checkRetiredRedirect(context: Context, locale: SeoLocale, slug: SeoSlug): Promise<void> {
  const path = seoPath(locale, slug);
  const destination = airportOnlyDestination(locale, slug);
  if (!destination) return;
  const { origin } = context;
  const response = await context.fetch(`${origin}${path}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const location = response.headers.get("location");
  check(
    context,
    `${path} permanently redirects to ${destination}`,
    [301, 308].includes(response.status) && (location === destination || location === `${origin}${destination}`),
    `status ${response.status} -> ${location ?? "no Location"}`,
  );
}

/**
 * Runs every discoverability check against one origin.
 *
 * Read-only and credential-free by construction: it issues GET requests to
 * public URLs and nothing else, so it is safe to point at Production from any
 * runner.
 */
export async function runDiscoverabilityChecks(options: { origin: string; fetch?: Fetcher }): Promise<DiscoverabilityReport> {
  const context: Context = {
    origin: new URL(options.origin).origin,
    fetch: options.fetch ?? ((url, init) => fetch(url, init)),
    checks: [],
    notes: [],
  };

  await checkShareLogo(context);
  await checkRobots(context);
  await checkContentApisStayUnlisted(context);
  const urls = await checkSitemap(context);
  if (urls.length > 0) await checkSitemapUrlsResolve(context, urls);
  for (const locale of seoLocales) await checkPageIdentity(context, locale);
  for (const slug of ["airport", "business"] as const) await checkPageIdentity(context, "ko", slug);
  for (const slug of ["where-to", "forecast"] as const) await checkRetiredRedirect(context, "ko", slug);
  // An English title with a real "&", served as &amp;: once /en itself carried
  // one; since the home became the airport glance only sub-pages do.
  await checkPageIdentity(context, "en", "airport");
  await checkEntryRedirect(context);

  const failed = context.checks.filter((item) => !item.ok);
  return { origin: context.origin, checks: context.checks, notes: context.notes, failed, ok: failed.length === 0 };
}

/** Human-readable rendering of a report, for the CLI and for job logs. */
export function summarizeDiscoverability(report: DiscoverabilityReport): string {
  const lines = [`KORETAIL discoverability check \u2014 ${report.origin}`, ""];
  for (const payload of report.notes) lines.push(JSON.stringify(payload));
  lines.push("");
  for (const item of report.checks) lines.push(`${item.ok ? "PASS" : "FAIL"}  ${item.name}  \u2014  ${item.detail}`);
  lines.push("");
  lines.push(`DISCOVERABILITY ${report.ok ? "OK" : "BROKEN"} \u2014 ${report.checks.length - report.failed.length}/${report.checks.length} checks passed`);
  if (!report.ok) {
    lines.push("", "Failing:");
    for (const item of report.failed) lines.push(`  - ${item.name}: ${item.detail}`);
  }
  return lines.join("\n");
}
