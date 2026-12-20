import { airportOnlyDestination } from "../app/airport-only-routes.ts";
/**
 * Does the discoverability check actually catch a site nobody can find?
 *
 * A checker that has only ever been watched pass proves nothing. These tests
 * serve deliberately broken sites to the real lib/discoverability.ts and
 * require it to fail on each one — above all on the staging robots.txt, the
 * failure that silently removes KORETAIL from every search engine while every
 * page still answers 200 and every screenshot still looks perfect.
 *
 * No network, no provider, no credential: the fetcher is a function.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

process.env.NEXT_PUBLIC_SITE_ORIGIN ??= "https://koretaildata.com";
// CI builds as staging (`RPK_DEPLOYMENT_STAGE: staging` in ci.yml), where
// app/sitemap.ts deliberately answers an empty list and app/robots.ts answers
// `Disallow: /`. These tests are about the PRODUCTION surface, so they state
// the stage they mean instead of inheriting whatever the runner had — the
// staging behaviour is asserted separately, in its own process, below.
process.env.RPK_DEPLOYMENT_STAGE = "production";

const { runDiscoverabilityChecks } = await import("../lib/discoverability.ts");
const { airportTravelGuidePaths, seoLocales, seoPath, standaloneSeoSlugs, pageTitle, pageDescription, siteOrigin, canonicalSlug } =
  await import("../app/seo-config.ts");

// The fixture site serves whatever origin THIS build is configured for. CI
// builds against its isolated localhost verification origin, so hardcoding the production host
// here would make the fixture disagree with the sitemap it is checking.
const ORIGIN = siteOrigin;
const logoPath = "/icon-512-20261216.png";
const logoBytes = readFileSync(new URL("../public" + logoPath, import.meta.url));

const { DOCUMENT_LANGUAGE, HREFLANG_TAG, decodeHtmlText, robotsAllows } = await import("../lib/discoverability.ts");
const { crawlableContentApis, CONTENT_API_ROBOTS_TAG } = await import("../lib/crawl-policy.ts");
const robotsModule = await import("../app/robots.ts");

/**
 * robots.txt exactly as the framework serializes `app/robots.ts`, so the
 * fixture below is THIS build's file and cannot drift from it. The format was
 * compared against the served `/robots.txt` of a production build.
 */
function serializeRobots(data) {
  const list = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
  let text = "";
  for (const rule of list(data.rules)) {
    for (const agent of list(rule.userAgent ?? "*")) text += `User-Agent: ${agent}\n`;
    for (const path of list(rule.allow)) text += `Allow: ${path}\n`;
    for (const path of list(rule.disallow)) text += `Disallow: ${path}\n`;
    text += "\n";
  }
  for (const sitemap of list(data.sitemap)) text += `Sitemap: ${sitemap}\n`;
  if (data.host) text += `Host: ${data.host}\n`;
  return text;
}

/** The robots.txt that produced the Search Console Soft 404s (until 2026-09-23). */
const BLINDING_ROBOTS = `User-Agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${siteOrigin}/sitemap.xml\n`;

/** Escapes like a real HTML serializer, so the fixture is not easier than production. */
const escapeHtml = (value) => value
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const koreanOnlyPaths = ["/service-guide", "/shopping-report/", ...airportTravelGuidePaths];

function indexablePaths() {
  return [...koreanOnlyPaths, ...seoLocales.flatMap((locale) => [
    seoPath(locale),
    ...standaloneSeoSlugs.filter(slug => canonicalSlug(slug) === slug && !airportOnlyDestination(locale, slug)).map((slug) => seoPath(locale, slug)),
  ])];
}

function previewTags(overrides = {}) {
  return [
    `<meta property="og:image" content="${overrides.image ?? ORIGIN + logoPath}"/>`,
    '<meta property="og:image:type" content="image/png"/>',
    `<meta property="og:image:width" content="${overrides.width ?? 512}"/>`,
    '<meta property="og:image:height" content="512"/>',
    `<meta name="twitter:image" content="${overrides.twitterImage ?? ORIGIN + logoPath}"/>`,
    `<meta name="twitter:card" content="${overrides.card ?? "summary"}"/>`,
    overrides.extra ?? "",
  ].join("");
}

function pageHtml(locale, slug, overrides = {}) {
  const path = seoPath(locale, slug);
  const title = overrides.title ?? pageTitle(locale, slug);
  const description = overrides.description ?? pageDescription(locale, slug);
  const alternates = seoLocales
    .map((other) => `<link rel="alternate" hreflang="${HREFLANG_TAG[other]}" href="${ORIGIN}${seoPath(other, slug)}"/>`)
    .join("");
  const jsonLd = JSON.stringify([
    { "@context": "https://schema.org", "@type": "WebPage", url: `${ORIGIN}${path}`, name: title },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [] },
  ]);
  return [
    `<!DOCTYPE html><html lang="${overrides.lang ?? DOCUMENT_LANGUAGE[locale]}"><head>`,
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}"/>`,
    overrides.robotsMeta ? `<meta name="robots" content="${overrides.robotsMeta}"/>` : "",
    `<link rel="canonical" href="${ORIGIN}${path}"/>`,
    alternates,
    `<link rel="alternate" hreflang="x-default" href="${ORIGIN}${seoPath("en", slug)}"/>`,
    previewTags(overrides),
    `<script type="application/ld+json">${jsonLd}</script>`,
    `</head><body>KORETAIL</body></html>`,
  ].join("");
}

function robotsTxt() {
  return serializeRobots(robotsModule.default());
}

function sitemapXml(paths, { lastmod = "2026-09-15T00:00:00.000Z", withAlternates = true } = {}) {
  const entries = paths.map((path) => [
    "<url>",
    `<loc>${ORIGIN}${path}</loc>`,
    withAlternates && !koreanOnlyPaths.includes(path) ? `<xhtml:link rel="alternate" hreflang="ko-KR" href="${ORIGIN}${path}"/>` : "",
    lastmod ? `<lastmod>${typeof lastmod === "function" ? lastmod() : lastmod}</lastmod>` : "",
    "</url>",
  ].join("")).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries}</urlset>`;
}

/** A site that is findable. Every fault below is one edit away from this. */
function healthySite(faults = {}) {
  const paths = faults.sitemapPaths ?? indexablePaths();
  return (url, init = {}) => {
    const { pathname } = new URL(url);
    const reply = (body, status = 200, headers = {}) =>
      Promise.resolve(new Response(body, { status, headers }));

    if (pathname === "/robots.txt") return reply(faults.robots ?? robotsTxt(), 200, { "content-type": "text/plain" });
    if (pathname === "/sitemap.xml") {
      return reply(faults.sitemap ?? sitemapXml(paths, faults.sitemapOptions), 200, { "content-type": "application/xml" });
    }
    if (pathname === logoPath) return reply(faults.bytes ?? logoBytes, faults.logoStatus ?? 200,
      { "content-type": faults.logoType ?? "image/png" });
    if (pathname === "/shopping-report/" || airportTravelGuidePaths.includes(pathname)) {
      return reply(`<html><head>${previewTags(faults.pageOverrides?.(pathname))}</head></html>`, 200, { "content-type": "text/html" });
    }
    if (pathname === "/service-guide") {
      const guide = faults.guide ?? {};
      return reply(`<html lang="ko"><head>
        <title>${guide.title ?? "코리테일 KORETAIL 서비스 소개"}</title>
        <link rel="canonical" href="${guide.canonical ?? url}"/>
        <meta property="og:url" content="${guide.ogUrl ?? url}"/>
        <meta property="og:title" content="${guide.ogTitle ?? "코리테일 KORETAIL 서비스 소개"}"/>
        ${previewTags(guide)}
        <meta name="robots" content="${guide.robots ?? "index,follow"}"/>
        </head></html>`, guide.status ?? 200, { "content-type": "text/html", "x-robots-tag": guide.robotsHeader ?? "index" });
    }
    if (crawlableContentApis.includes(pathname)) {
      const tag = "contentApiRobotsTag" in faults ? faults.contentApiRobotsTag : CONTENT_API_ROBOTS_TAG;
      return reply("{}", 200, { "content-type": "application/json", ...(tag ? { "x-robots-tag": tag } : {}) });
    }
    if (pathname === "/") {
      return init.redirect === "manual"
        ? reply("", 308, { location: `${ORIGIN}/ko` })
        : reply(pageHtml("ko"), 200, { "content-type": "text/html" });
    }

    const segments = pathname.split("/").filter(Boolean);
    const locale = segments[0];
    if (!seoLocales.includes(locale)) return reply("not found", 404);
    const slug = segments[1] === "tourism-desk" ? "tourism-desk" : segments[1];
    if (faults.missingPaths?.includes(pathname)) return reply("not found", 404);
    const destination = airportOnlyDestination(locale, slug);
    if (destination) {
      const { status = 308, location = destination } = faults.retiredRedirects?.[pathname] ?? {};
      return init.redirect === "manual"
        ? reply("", status, { location })
        : reply(pageHtml(locale), 200, { "content-type": "text/html" });
    }
    return reply(pageHtml(locale, slug, faults.pageOverrides?.(pathname) ?? {}), 200, { "content-type": "text/html" });
  };
}

async function run(faults) {
  return runDiscoverabilityChecks({ origin: ORIGIN, fetch: healthySite(faults) });
}

function failing(report) {
  return report.failed.map((item) => item.name);
}

test("a findable site passes every check", async (t) => {
  const report = await run({});
  t.diagnostic(`${report.checks.length} checks for ${indexablePaths().length} sitemap URLs`);
  assert.equal(report.ok, true, `unexpected failures: ${failing(report).join(", ")}`);
  assert.ok(report.checks.length >= 50, `expected a substantial check set, got ${report.checks.length}`);
});

test("the staging robots.txt on production is caught — the silent de-indexing", async () => {
  // Exactly what app/robots.ts answers when RPK_DEPLOYMENT_STAGE === "staging",
  // which deploy-cloudflare.yml takes from `inputs.stage || 'production'`.
  const report = await run({ robots: "User-Agent: *\nDisallow: /\n" });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes("crawling is allowed (no blanket Disallow: /)"),
    "a production robots.txt that forbids every crawler must fail loudly");
});

test("search and preview agents can fetch public pages even when training is restricted", async () => {
  const rules = robotsTxt() + "\nUser-agent: GPTBot\nDisallow: /\n";
  assert.equal((await run({ robots: rules })).ok, true);
  for (const agent of ["Yeti", "Googlebot", "bingbot", "OAI-SearchBot", "PerplexityBot", "Claude-SearchBot", "facebookexternalhit"]) {
    const robots = rules + `\nUser-agent: ${agent}\nAllow: /\n\nUser-agent: ${agent}\nDisallow: /service-guide\n`;
    const report = await run({ robots });
    assert.ok(report.failed.some(item => item.detail.includes(agent + " /service-guide")), agent);
  }
});

test("search and social crawlers need access to the official logo", async () => {
  for (const agent of ["Yeti", "Googlebot-Image"]) {
    const robots = robotsTxt() + `\nUser-agent: ${agent}\nDisallow: /icon-192-20261216.png\n`;
    assert.ok((await run({ robots })).failed.some(item => item.detail.includes(agent + " /icon-192-20261216.png")));
  }
  for (const agent of ["facebookexternalhit", "meta-externalfetcher", "Twitterbot", "Googlebot-Image", "Yeti", "OAI-SearchBot"]) {
    const robots = robotsTxt() + `\nUser-agent: ${agent}\nDisallow: ${logoPath}\n`;
    const report = await run({ robots });
    assert.ok(report.failed.some(item => item.detail.includes(agent + " " + logoPath)), agent);
  }
});

test("each sitemap page shares just the approved square logo, including static and deep links", async () => {
  for (const [target, overrides] of [
    ["/ko", { image: logoPath }], ["/ja", { twitterImage: "https://example.org" + logoPath }],
    ["/shopping-report/", { card: "summary_large_image" }],
    [airportTravelGuidePaths[0], { width: 1200 }],
    ["/zh/about", { extra: '<meta property="og:image" content="/legacy.jpg"/>' }],
    ["/en/airport", { extra: "<meta property='og:image:secure_url' content='/legacy.jpg'/>" }],
  ]) {
    const report = await run({ pageOverrides: path => path === target ? overrides : {} });
    assert.ok(report.failed.some(item => item.name.startsWith(target + " ")), target);
  }
});

test("the logo must be a direct 200 PNG with a 512 by 512 pixel header", async () => {
  const wrongWidth = Buffer.from(logoBytes), wrongHeight = Buffer.from(logoBytes), wrongSignature = Buffer.from(logoBytes);
  wrongWidth.writeUInt32BE(1200, 16);
  wrongHeight.writeUInt32BE(630, 20);
  wrongSignature[0] = 0;
  for (const fault of [
    { logoStatus: 302 }, { logoType: "image/jpeg" }, { bytes: "PNGDATA" },
    { bytes: logoBytes.subarray(0, 24) }, { bytes: wrongSignature }, { bytes: wrongWidth }, { bytes: wrongHeight },
  ]) {
    assert.ok(failing(await run(fault)).some(name => name.includes("512")));
  }
});

test("the robots.txt that turned every page into a Soft 404 is caught", async () => {
  // Search Console, 2026-09: /ja/hongdae and en/tourism-desk/{hongdae,
  // myeongdong,seongsu} reported as Soft 404. Every page draws its content
  // from /api/live/summary after it loads, and Googlebot obeys robots.txt for
  // that request too — so under `Disallow: /api/` the page it rendered said
  // only "Could not load data". The old check passed this file, because it
  // tested for the presence of that very line.
  const report = await run({ robots: BLINDING_ROBOTS });
  assert.equal(report.ok, false);
  assert.deepEqual(failing(report), ["the data every page renders with is crawlable"]);
  assert.match(report.failed[0].detail, /\/api\/live\/summary, \/api\/live\/predictions/);
});

test("opening all of /api/ to fix rendering is caught too", async () => {
  // The lazy fix. It would let crawlers into write and operational endpoints.
  const report = await run({ robots: `User-Agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n` });
  assert.equal(report.ok, false);
  assert.deepEqual(failing(report), ["the internal API stays uncrawled"]);
});

test("a crawlable content API without noindex is caught", async () => {
  // Crawlable is only safe because the response tells Google not to list it;
  // without the tag a raw JSON body can surface as a search result.
  const report = await run({ contentApiRobotsTag: null });
  assert.equal(report.ok, false);
  assert.deepEqual(failing(report), crawlableContentApis.map((path) => `${path} is kept out of the index`));
});

test("robots.txt is evaluated by RFC 9309 precedence, not by spotting a line", () => {
  const rules = "User-Agent: *\nAllow: /\nAllow: /api/live/summary\nDisallow: /api/\n";
  assert.equal(robotsAllows(rules, "/ja/hongdae"), true);
  assert.equal(robotsAllows(rules, "/api/live/summary"), true, "the longer Allow beats Disallow: /api/");
  assert.equal(robotsAllows(rules, "/api/live/summary?date=2026-09-23"), true, "rules match by prefix, query included");
  assert.equal(robotsAllows(rules, "/api/health"), false);
  assert.equal(robotsAllows(rules, "/api/"), false);
  // Order in the file does not matter; length does.
  assert.equal(robotsAllows("User-Agent: *\nDisallow: /api/\nAllow: /api/live/summary\n", "/api/live/summary"), true);
  // A tie goes to Allow.
  assert.equal(robotsAllows("User-Agent: *\nDisallow: /api/x\nAllow: /api/x\n", "/api/x"), true);
  // `*` and `$`.
  assert.equal(robotsAllows("User-Agent: *\nDisallow: /*.json$\n", "/a/b.json"), false);
  assert.equal(robotsAllows("User-Agent: *\nDisallow: /*.json$\n", "/a/b.json?x=1"), true);
  // An empty Disallow permits everything.
  assert.equal(robotsAllows("User-Agent: *\nDisallow:\n", "/api/health"), true);
  // A group naming Googlebot replaces the `*` group for Googlebot entirely.
  const specific = "User-Agent: *\nDisallow: /\n\nUser-Agent: Googlebot\nAllow: /\n";
  assert.equal(robotsAllows(specific, "/ko"), true);
  assert.equal(robotsAllows(specific, "/ko", "bingbot"), false);
  // Consecutive User-Agent lines share one group.
  assert.equal(robotsAllows("User-Agent: a\nUser-Agent: googlebot\nDisallow: /x\n", "/x"), false);
});

test("an empty sitemap is caught, not read as a quiet day", async () => {
  const report = await run({ sitemap: sitemapXml([]) });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes("sitemap.xml is not empty"));
  assert.ok(failing(report).includes("every page this build publishes is in the sitemap"));
});

test("a page this build publishes but the sitemap omits is caught", async () => {
  const kept = indexablePaths().filter((path) => path !== "/ko/airport");
  const report = await run({ sitemapPaths: kept });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes("every page this build publishes is in the sitemap"));
});

test("a sitemap URL that 404s is caught", async () => {
  const report = await run({ missingPaths: ["/ja/airport"] });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes("every sitemap URL answers 200 without redirecting"));
});

test("both static Korean pages must appear at their final URLs", async () => {
  for (const missing of ["/shopping-report/", "/service-guide"]) {
    const report = await run({ sitemapPaths: indexablePaths().filter(path => path !== missing) });
    assert.ok(failing(report).includes("every page this build publishes is in the sitemap"), missing);
  }
  const redirect = await run({ guide: { status: 307 } });
  assert.ok(failing(redirect).includes("every sitemap URL answers 200 without redirecting"));
});

test("a 200 service guide still needs the correct search and share identity", async () => {
  for (const guide of [
    { canonical: ORIGIN + "/ko" }, { ogUrl: ORIGIN + "/service-guide.html" },
    { title: "KORETAIL" }, { ogTitle: "코리테일" }, { image: logoPath },
    { card: "summary_large_image" }, { twitterImage: ORIGIN + "/legacy.jpg" },
    { image: ORIGIN + "/wrong.png" }, { robots: "noindex" }, { robotsHeader: "noindex" },
  ]) {
    const report = await run({ guide });
    assert.ok(failing(report).some(name => name.startsWith("/service-guide")), JSON.stringify(guide));
  }
});

test("lastmod that changes on every read is caught", async () => {
  // The pre-2026-09-15 sitemap used `lastModified: new Date()`, so every crawl
  // was told the whole site had just changed. Google discards a lastmod it
  // cannot trust, and it does not discard it per URL.
  const report = await run({ sitemapOptions: { lastmod: () => new Date().toISOString() + Math.random() } });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes("lastmod is stable between two reads"));
});

test("optional lastmod can be omitted from both sitemap reads", async () => {
  const report = await run({ sitemapOptions: { lastmod: null } });
  assert.equal(report.ok, true, `unexpected failures: ${failing(report).join(", ")}`);
});

async function runSitemapReads(first, second, secondStatus = 200, secondType = "application/xml") {
  const fetch = healthySite({});
  let reads = 0;
  return runDiscoverabilityChecks({ origin: ORIGIN, fetch: (url, init) => {
    if (new URL(url).pathname !== "/sitemap.xml") return fetch(url, init);
    const isFirst = reads++ === 0;
    return Promise.resolve(new Response(isFirst ? first : second, {
      status: isFirst ? 200 : secondStatus,
      headers: { "content-type": isFirst ? "application/xml" : secondType },
    }));
  } });
}

test("lastmod appearing or disappearing between reads is caught", async () => {
  const omitted = sitemapXml(indexablePaths(), { lastmod: null });
  const dated = sitemapXml(indexablePaths());
  for (const [first, second] of [[omitted, dated], [dated, omitted]]) {
    const report = await runSitemapReads(first, second);
    assert.ok(failing(report).includes("lastmod is stable between two reads"));
  }
});

test("omitted lastmod does not hide a failed, non-XML or empty second sitemap", async () => {
  const omitted = sitemapXml(indexablePaths(), { lastmod: null });
  for (const [body, status, type] of [[omitted, 503, "application/xml"], [omitted, 200, "text/html"], [sitemapXml([], { lastmod: null }), 200, "application/xml"]]) {
    const report = await runSitemapReads(omitted, body, status, type);
    assert.ok(failing(report).includes("lastmod is stable between two reads"));
  }
});

test("lastmod stability follows each URL rather than sitemap order", async () => {
  const paths = indexablePaths();
  const first = sitemapXml(paths);
  const reordered = await runSitemapReads(first, sitemapXml([...paths].reverse()));
  assert.equal(reordered.ok, true);
  const reassigned = await runSitemapReads(first,
    sitemapXml(paths).replace("<lastmod>2026-09-15T00:00:00.000Z</lastmod>", "<lastmod>2026-09-16T00:00:00.000Z</lastmod>"));
  assert.ok(failing(reassigned).includes("lastmod is stable between two reads"));
});

test("a sitemap with no locale alternates is caught", async () => {
  const report = await run({ sitemapOptions: { withAlternates: false } });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes("the sitemap declares its locale alternates"));
});

test("a noindex meta tag is caught", async () => {
  const report = await run({ pageOverrides: (path) => (path === "/ko" ? { robotsMeta: "noindex, nofollow" } : {}) });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes("/ko is indexable"));
});

test("a description that merely repeats the title is caught", async () => {
  // The real defect this was written for: descriptions.predictions was a copy
  // of titles.predictions in all four locales, brand pipe included.
  const report = await run({
    pageOverrides: (path) => (path === "/ko/business" ? { description: "운영 브리핑", title: "운영 브리핑" } : {}),
  });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes("/ko/business description is not a copy of the title"));
  assert.ok(failing(report).includes("/ko/business description is long enough to be a snippet"));
});

test("retired Seoul URLs must permanently redirect to the same-origin airport home", async () => {
  const report = await run({
    retiredRedirects: {
      "/ko/where-to": { status: 302 },
      "/ko/forecast": { location: "https://example.org/ko" },
    },
  });
  assert.deepEqual(failing(report).filter((name) => name.includes("permanently redirects")), [
    "/ko/where-to permanently redirects to /ko",
    "/ko/forecast permanently redirects to /ko",
  ]);
});

test("a stale edge serving another build's metadata is caught", async () => {
  const report = await run({
    pageOverrides: (path) => (path === "/en" ? { title: "RetailPulse Korea — old build" } : {}),
  });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes("/en serves the metadata this build declares"));
});

test("a wrong html lang is caught", async () => {
  const report = await run({ pageOverrides: (path) => (path === "/ja" ? { lang: "en" } : {}) });
  assert.equal(report.ok, false);
  assert.ok(failing(report).includes('/ja declares lang="ja"'));
});

test("the check issues only GET requests and never carries a credential", async () => {
  const seen = [];
  const site = healthySite({});
  await runDiscoverabilityChecks({
    origin: ORIGIN,
    fetch: (url, init) => { seen.push({ url, init }); return site(url, init); },
  });
  assert.ok(seen.length > 0);
  assert.equal(seen.filter(({url}) => url === ORIGIN + "/service-guide").length, 1);
  const logoRequests = seen.filter(({url}) => url === ORIGIN + logoPath);
  assert.equal(logoRequests.length, 1);
  assert.equal(logoRequests[0].init.redirect, "manual");
  for (const { init } of seen) {
    assert.ok(!init?.method || init.method === "GET", `unexpected method ${init?.method}`);
    assert.equal(init?.body, undefined, "a discoverability check must never send a body");
    assert.equal(init?.headers, undefined, "no header means no credential can be attached");
  }
});

test("the summary probe reads a real cache key: the gateway keeps it, so it is not the shared plain entry", async () => {
  // The gateway drops every query the summary route does not read, so a probe
  // like ?discoverability=<time> would land on the shared entry and could show a
  // copy an older build produced. The probe's month is a real parameter.
  const { canonicalSummaryUrl } = await import("../worker/summary-cache-key.ts");
  const seen = [];
  const site = healthySite({});
  await runDiscoverabilityChecks({ origin: ORIGIN, fetch: (url, init) => { seen.push(String(url)); return site(url, init); } });
  const probe = seen.find((url) => url.includes("/api/live/summary"));
  assert.ok(probe, "the summary API is probed");
  assert.equal(canonicalSummaryUrl(new URL(probe)), probe, "nothing in the probe URL is dropped by the gateway");
  assert.match(probe, /\?month=20\d{2}-\d{2}$/);
  assert.doesNotMatch(probe, /discoverability=/);
});

// ── The metadata this build declares, checked at the source ────────────────
// The tests above prove the live checker catches a broken site. These prove
// this checkout is not the broken site.

const sitemapModule = await import("../app/sitemap.ts");

test("no page's description is a copy of its own title, in any locale", async () => {
  const offenders = [];
  for (const locale of seoLocales) {
    const pages = [undefined, ...standaloneSeoSlugs, "tourism-desk"];
    for (const slug of pages) {
      const title = pageTitle(locale, slug).replace(/\s*\|\s*KORETAIL$/, "").trim();
      const description = pageDescription(locale, slug).replace(/\s*\|\s*KORETAIL$/, "").trim();
      if (description === title) offenders.push(`${locale}/${slug ?? "home"}`);
    }
  }
  assert.deepEqual(offenders, [],
    "a description that repeats the title tells a searcher nothing, so Google writes its own snippet instead");
});

test("every description is long enough to survive as a search snippet", async () => {
  const { snippetWidth, MINIMUM_SNIPPET_WIDTH } = await import("../lib/discoverability.ts");
  const short = [];
  for (const locale of seoLocales) {
    for (const slug of [undefined, ...standaloneSeoSlugs, "tourism-desk"]) {
      const width = snippetWidth(pageDescription(locale, slug));
      if (width < MINIMUM_SNIPPET_WIDTH) short.push(`${locale}/${slug ?? "home"} (width ${width})`);
    }
  }
  assert.deepEqual(short, []);
});

test("snippet width counts CJK as wide, so the four locales are judged on the same scale", async () => {
  const { snippetWidth } = await import("../lib/discoverability.ts");
  assert.equal(snippetWidth("abcd"), 4);
  assert.equal(snippetWidth("\uBA85\uB3D9"), 4, "Hangul is full-width");
  assert.equal(snippetWidth("\u660E\u6D1E"), 4, "Han is full-width");
  assert.ok(snippetWidth("\u67E5\u770BKORETAIL") > "\u67E5\u770BKORETAIL".length,
    "a raw character count would under-measure a mixed CJK/Latin snippet");
});

test("the sitemap does not invent modification dates without content-change evidence", () => {
  const entries = sitemapModule.default();
  assert.ok(entries.length > 0);
  // Only the reviewed static guide has an editorial revision. Do not give
  // the dynamic dashboards the guide date or a new date on every build.
  const dated = entries.filter(entry => entry.lastModified !== undefined);
  assert.deepEqual(dated, [{url: ORIGIN + "/service-guide", lastModified: "2026-12-20"}]);
  const html = readFileSync(new URL("../public/service-guide.html", import.meta.url), "utf8");
  assert.ok(html.includes('href="/ko">koretaildata.com</a>'));
  assert.ok(html.includes('href="/ko/airport">공항현황</a>'));
  assert.ok(!html.includes('href="/ko?entry=glance"'));
});

test("every localized sitemap entry declares all four locales plus x-default", () => {
  const allEntries = sitemapModule.default();
  const singleLocale = allEntries.filter(entry => koreanOnlyPaths.some(path => entry.url === ORIGIN + path));
  assert.deepEqual(singleLocale.map(entry => entry.url).sort(), koreanOnlyPaths.map(path => ORIGIN + path).sort());
  assert.ok(singleLocale.every(entry => !entry.alternates));
  const entries = allEntries.filter(entry => !singleLocale.includes(entry));
  // Without this, an empty sitemap would pass by iterating nothing — which is
  // exactly how this test first passed under the staging flag while the two
  // beside it failed.
  // A slug that serves the home's page (airport-glance since PR #357) is listed once, as the home.
  const listed = standaloneSeoSlugs.filter((slug) => canonicalSlug(slug) === slug && !airportOnlyDestination("ko", slug));
  assert.equal(entries.length, seoLocales.length * (listed.length + 1));
  assert.equal(entries.filter((entry) => entry.url.endsWith("/airport-glance")).length, 0,
    "the glance URL names the home as canonical, so the sitemap lists only the home");
  for (const entry of entries) {
    const languages = entry.alternates?.languages ?? {};
    assert.deepEqual(
      Object.keys(languages).sort(),
      ["en", "ja-JP", "ko-KR", "x-default", "zh-CN"],
      `${entry.url} does not declare its translations, so the four locales compete instead of pooling`,
    );
    for (const href of Object.values(languages)) {
      assert.ok(href.startsWith(`${ORIGIN}/`), `${href} must be absolute and on the canonical origin`);
    }
  }
});

test("the discoverability check is actually wired to a workflow, not decorative", async () => {
  const { readFile, readdir } = await import("node:fs/promises");
  const dir = new URL("../.github/workflows/", import.meta.url);
  const files = await readdir(dir);
  const bodies = await Promise.all(files.map((file) => readFile(new URL(file, dir), "utf8")));
  const runners = files.filter((_, index) => bodies[index].includes("check:discoverability"));
  assert.ok(runners.length > 0,
    "lib/discoverability.ts exists and nothing runs it — exactly the decorative mechanism it was written to replace");
  const workflow = bodies[files.indexOf(runners[0])];
  assert.match(workflow, /workflow_run:/, "it must run automatically after a deploy, not only when someone remembers");
  assert.match(workflow, /workflows: \[Deploy Cloudflare\]/);
});

test("this build lets a crawler render every page with its data, and nothing else under /api/", () => {
  const served = robotsTxt();
  for (const path of crawlableContentApis) {
    assert.equal(robotsAllows(served, path), true, `${path} is blocked: pages render as the load-failure message`);
    assert.ok(existsSync(new URL(`../app${path}/route.ts`, import.meta.url)), `${path} names no route in this build`);
  }
  // Every /api/ route that is not a page's content stays uncrawled.
  const routes = readdirSync(new URL("../app/api/", import.meta.url), { recursive: true })
    .filter((file) => file.endsWith("route.ts"))
    .map((file) => `/api/${file.replace(/\/?route\.ts$/, "")}`);
  const opened = routes.filter((path) => robotsAllows(served, path) && !crawlableContentApis.includes(path));
  assert.ok(routes.length > crawlableContentApis.length, `found ${routes.length} API routes`);
  assert.deepEqual(opened, [], "only the page-content APIs may be crawlable");
});

test("every response a crawler can get from a content API tells it not to index", async () => {
  // Run the real handlers. Under Node there is no D1 binding, so the summary
  // answers through its degraded path and predictions through its 503 path —
  // the two a crawler is most likely to meet in an outage. The live summary
  // path is asserted in tests/summary-round-trips.test.mjs.
  const summary = await import("../app/api/live/summary/route.ts");
  const predictions = await import("../app/api/live/predictions/route.ts");
  const flights = await import("../app/api/live/flights/route.ts");
  const airportMonths = await import("../app/api/live/airport-months/route.ts");
  const airportDays = await import("../app/api/live/airport-days/route.ts");
  const commercialMonths = await import("../app/api/live/commercial-months/route.ts");
  const usual = await import("../app/api/live/usual/route.ts");
  const responses = {
    "summary (degraded)": await summary.GET(new Request(`${ORIGIN}/api/live/summary`)),
    "predictions (unknown area)": await predictions.GET(new Request(`${ORIGIN}/api/live/predictions?area=nowhere`)),
    "predictions (unavailable)": await predictions.GET(new Request(`${ORIGIN}/api/live/predictions?area=hongdae`)),
    // The pages these four render (home, airport, consumption, store) became crawlable on 2026-10-13.
    "flights (unavailable)": await flights.GET(new Request(`${ORIGIN}/api/live/flights`)),
    "airport-months (unavailable)": await airportMonths.GET(new Request(`${ORIGIN}/api/live/airport-months`)),
    "airport-days (unavailable)": await airportDays.GET(new Request(`${ORIGIN}/api/live/airport-days`)),
    "commercial-months (unavailable)": await commercialMonths.GET(new Request(`${ORIGIN}/api/live/commercial-months?area=myeongdong`)),
    "usual (unavailable)": await usual.GET(new Request(`${ORIGIN}/api/live/usual?area=myeongdong`)),
  };
  assert.deepEqual(
    Object.fromEntries(Object.entries(responses).map(([name, response]) => [name, response.headers.get("x-robots-tag")])),
    Object.fromEntries(Object.keys(responses).map((name) => [name, CONTENT_API_ROBOTS_TAG])),
  );
  assert.equal(responses["summary (degraded)"].status, 200);
  assert.equal(responses["predictions (unknown area)"].status, 410);
  assert.equal(responses["predictions (unavailable)"].status, 410);
});

test("the staging flag really does withhold the whole site from crawlers", async () => {
  // The catastrophe this file exists for, asserted against the real modules
  // in their own process so the flag is read at import time. Both halves
  // matter: an empty sitemap alone would still leave the pages crawlable,
  // and a blanket disallow alone would still advertise every URL.
  const { execFileSync } = await import("node:child_process");
  const script = [
    'const s = (await import("./app/sitemap.ts")).default;',
    'const r = (await import("./app/robots.ts")).default;',
    'console.log(JSON.stringify({ entries: s().length, disallow: r().rules.disallow }));',
  ].join("\n");
  const output = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", script], {
    env: { ...process.env, RPK_DEPLOYMENT_STAGE: "staging", NEXT_PUBLIC_SITE_ORIGIN: ORIGIN },
    encoding: "utf8",
  });
  const staging = JSON.parse(output.trim().split("\n").at(-1));
  assert.equal(staging.entries, 0, "a staging build must offer no URLs for indexing");
  assert.equal(staging.disallow, "/", "a staging build must forbid every crawler");
});

// ── Two bugs the first Production run found in this checker itself ─────────

test("the expected document lang matches what the app actually enforces", async () => {
  // The checker expected ko-KR/ja-JP and called six correct pages broken.
  // hreflang names a translation for a region; a document's own `lang` names
  // the language it is written in. They are different, and this holds the
  // checker's map against the two files that decide the real thing.
  const { readFile } = await import("node:fs/promises");
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const app = await readFile(new URL("../app/retailpulse-app.tsx", import.meta.url), "utf8");

  const declared = [...new Set(Object.values(DOCUMENT_LANGUAGE))].sort();
  const supported = JSON.parse(layout.match(/supportedDocumentLanguages = new Set\((\[[^\]]+\])\)/)[1].replace(/'/g, '"')).sort();
  assert.deepEqual(declared, supported, "app/layout.tsx rejects any lang outside its own set");

  const appMap = app.match(/const htmlLang: Record<Lang, string> = \{([^}]+)\}/)[1].replace(/\s+/g, " ");
  for (const [locale, lang] of Object.entries(DOCUMENT_LANGUAGE)) {
    assert.ok(appMap.includes(`${locale}: "${lang}"`), `${locale} -> ${lang} must match app/retailpulse-app.tsx, which reads: ${appMap}`);
  }

  // And the two maps must stay distinct where they genuinely differ.
  assert.notEqual(DOCUMENT_LANGUAGE.ko, HREFLANG_TAG.ko);
  assert.notEqual(DOCUMENT_LANGUAGE.ja, HREFLANG_TAG.ja);
});

test("metadata is compared as a reader sees it, not as HTML spells it", () => {
  // `/en`'s title contains an ampersand. Served as `&amp;`, compared against a
  // decoded string, it read as "the edge is serving a different build".
  assert.equal(decodeHtmlText("Incheon Airport &amp; Seoul Areas"), "Incheon Airport & Seoul Areas");
  assert.equal(decodeHtmlText("&lt;b&gt; &quot;q&quot; &#39;a&#39;"), `<b> "q" 'a'`);
  assert.equal(decodeHtmlText("&amp;amp;"), "&amp;", "one pass only; a double-decode would corrupt real text");
  assert.equal(decodeHtmlText("nothing to decode"), "nothing to decode");
  // The /en home title lost its ampersand when the home became the airport glance; /en/airport (also checked live) keeps one.
  assert.ok(pageTitle("en", "airport").includes("&"), "if this stops being true the regression above stops being covered");
});

test("a real ampersand in served metadata is not mistaken for a stale build", async () => {
  const report = await run({});
  assert.equal(report.ok, true, `unexpected failures: ${failing(report).join(", ")}`);
  const enTitle = report.notes.find((note) => note.page === "/en/airport")?.title;
  assert.equal(enTitle, pageTitle("en", "airport"));
});


test("content API exceptions do not expose sibling or nested internal paths", async () => {
  const { default: robots } = await import("../app/robots.ts");
  const rules = robots().rules;
  const text = ["User-agent: *", ...[rules.allow].flat().map(path => `Allow: ${path}`),
    ...[rules.disallow].flat().map(path => `Disallow: ${path}`)].join("\n");
  for (const path of crawlableContentApis) {
    assert.equal(robotsAllows(text, path), true);
    assert.equal(robotsAllows(text, `${path}?date=2026-09-27&area=hongdae`), true);
    for (const suffix of ["-internal", "/debug", "Backup", "/"]) {
      assert.equal(robotsAllows(text, `${path}${suffix}`), false, `${path}${suffix}`);
    }
  }
  for (const path of ["/api/health", "/api/beta-signups", "/api/live/duty-free-exchange", "/api/live/events"]) {
    assert.equal(robotsAllows(text, path), false);
  }
});

test("verified allowance content is crawlable, not sibling or internal endpoints", () => {
 const served = robotsTxt();
 assert.equal(robotsAllows(served, "/api/airport/allowance-status"), true);
 assert.equal(robotsAllows(served, "/api/airport/allowance-status?probe=1"), true);
 for (const path of ["/api/airport/allowance-status-internal", "/api/airport/allowance-status/debug", "/api/airport/allowance-update"]) {
  assert.equal(robotsAllows(served, path), false);
 }
});

test("the optional reader guide cites canonical, public pages in the actual sitemap", async () => {
  const {default: sitemap} = await import("../app/sitemap.ts");
  const paths = new Set(sitemap().map(entry => new URL(entry.url).pathname));
  const guide = readFileSync(new URL("../public/llms.txt", import.meta.url), "utf8");
  const links = [...guide.matchAll(/\]\(([^)]+)\)/g)].map(match => new URL(match[1]));
  for (const path of ["/ko", "/service-guide", "/ko/about", "/en/about", ...airportTravelGuidePaths]) {
    assert.ok(links.some(link => link.pathname === path), path);
  }
  for (const link of links) {
    assert.equal(link.href, "https://koretaildata.com" + link.pathname);
    assert.ok(paths.has(link.pathname), link.pathname);
  }
});
