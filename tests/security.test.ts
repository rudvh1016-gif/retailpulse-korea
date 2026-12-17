import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { redactDataGoKrSecrets } from "../lib/data-go-kr.mjs";
import { redirectHttpToHttps } from "../worker/https-redirect";

test("data.go.kr diagnostics redact decoded, encoded, and keyed URL forms", () => {
  const decoded = "sample+/key==";
  const encoded = "sample%2B%2Fkey%3D%3D";
  const diagnostic = [
    decoded,
    encoded,
    `https://apis.data.go.kr/example?serviceKey=${encoded}&pageNo=1`,
  ].join(" | ");
  const redacted = redactDataGoKrSecrets(diagnostic, encoded);

  assert.doesNotMatch(redacted, /sample/);
  assert.doesNotMatch(redacted, /serviceKey=(?!\[REDACTED\])/);
  assert.match(redacted, /\[REDACTED\]/);
});

test("Worker redirects HTTP requests to the same HTTPS URL", () => {
  const response = redirectHttpToHttps(new Request("http://koretaildata.com/ko?source=domain-check"));

  assert.equal(response?.status, 308);
  assert.equal(response?.headers.get("location"), "https://koretaildata.com/ko?source=domain-check");
});

test("Worker leaves HTTPS requests unchanged", () => {
  assert.equal(redirectHttpToHttps(new Request("https://koretaildata.com/ko")), undefined);
});

test("Worker leaves loopback HTTP requests available for local rendering", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]", "terminal.local"]) {
    assert.equal(redirectHttpToHttps(new Request(`http://${host}/ko`)), undefined);
  }
});

test("production-facing source contains no chatgpt.site canonical", async () => {
  const files = ["app/layout.tsx", "app/seo-config.ts", "app/sitemap.ts", "app/robots.ts", "next.config.ts", "wrangler.production.jsonc"];
  for (const file of files) {
    const body = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(body, /retailpulse-seoul\.rudvh1016\.chatgpt\.site/);
  }
});

test("technical handoff documents are not public assets", async () => {
  const files = await readdir(new URL("../public", import.meta.url));
  assert.equal(files.some((file) => file.endsWith(".md")), false);
});

test("beta signup is disabled by default and guarded when enabled", async () => {
  const route = await readFile(new URL("../app/api/beta-signups/route.ts", import.meta.url), "utf8");
  const page = await readFile(new URL("../app/retailpulse-app.tsx", import.meta.url), "utf8");
  assert.match(route, /ENABLE_BETA_SIGNUPS !== "true"/);
  assert.match(route, /payload_too_large/);
  assert.match(route, /invalid_origin/);
  assert.match(page, /NEXT_PUBLIC_ENABLE_BETA_SIGNUP === "true"/);
});

test("production headers include clickjacking, sniffing and privacy protections", async () => {
  const config = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");
  for (const header of ["Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy", "X-Frame-Options"]) assert.match(config, new RegExp(header));
});

/**
 * Which outside hosts may run code in a reader's browser, named one by one.
 *
 * Asserting only that a Content-Security-Policy EXISTS let its contents drift
 * without review — a policy naming any host at all would have passed. Every
 * entry below is a deliberate decision, so adding or removing one has to be a
 * deliberate edit here too.
 */
test("the CSP allows exactly the outside hosts we decided on", async () => {
  const config = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");
  const policy = config.match(/"Content-Security-Policy", value: "([^"]+)"/)?.[1];
  assert.ok(policy, "the policy must be readable as a single string");

  const directive = (name: string) => policy.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `)) ?? "";
  const hosts = (name: string) => directive(name).split(/\s+/).filter((token) => token.startsWith("http")).sort();

  assert.deepEqual(hosts("script-src"), [
    "https://static.cloudflareinsights.com", // Cloudflare Web Analytics beacon
    "https://www.googletagmanager.com",      // the existing, currently-off GA4 option
  ], "a new script host means someone else's code can run on every page");

  assert.deepEqual(hosts("connect-src"), [
    "https://*.analytics.google.com",
    "https://*.google-analytics.com",
    "https://cloudflareinsights.com",        // /cdn-cgi/rum receives the page view
    "https://www.googletagmanager.com",
  ], "a new connect host means reader data can be sent somewhere new");

  // The beacon host is useless without somewhere to report to, and vice
  // versa. Half the pair is a silent failure, so neither may stand alone.
  assert.equal(
    policy.includes("https://static.cloudflareinsights.com"),
    policy.includes("https://cloudflareinsights.com"),
    "Cloudflare Web Analytics needs the script host AND the reporting host",
  );

  // Nothing may be loaded from an arbitrary origin.
  assert.ok(!/script-src[^;]*\*[^.]/.test(policy), "script-src must never carry a bare wildcard");
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /base-uri 'self'/);
});

test("staging deployments are explicitly noindex", async () => {
  const config = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const robots = await readFile(new URL("../app/robots.ts", import.meta.url), "utf8");
  const sitemap = await readFile(new URL("../app/sitemap.ts", import.meta.url), "utf8");
  assert.match(config, /X-Robots-Tag/);
  assert.match(layout, /isStagingDeployment/);
  assert.match(robots, /disallow: "\/"/);
  assert.match(sitemap, /return \[\]/);
});

test("manual S2 import stays confirmed, bounded, isolated, and unscheduled", async () => {
  const script = await readFile(new URL("../scripts/import-oneshot.ts", import.meta.url), "utf8");
  const collector = await readFile(new URL("../lib/collector.ts", import.meta.url), "utf8");
  const workflow = await readFile(new URL("../.github/workflows/import-oneshot.yml", import.meta.url), "utf8");

  assert.match(script, /RPK_ONESHOT_CONFIRM !== "IMPORT"/);
  assert.ok(script.indexOf("RPK_ONESHOT_CONFIRM") < script.indexOf("new CloudflareD1RestDatabase"));
  assert.match(script, /seoul_foreign:\s*\(\)\s*=>\s*collectSeoulForeignPresence\(env\)/);
  assert.match(script, /store_dynamics:\s*\(\)\s*=>\s*collectStoreDynamics\(env\)/);
  for (const evidence of ["providerRequests", "sourceHealth", "lastGoodPreserved"]) {
    assert.match(script, new RegExp(evidence), `one-shot output must retain ${evidence} evidence`);
  }
  assert.match(script, /if \(failures > 0\) process\.exitCode = 1/,
    "one successful companion source must never mask a failed selected import");
  assert.match(collector, /configuredCodes.*new Set/);
  assert.doesNotMatch(collector, /1\/1\//);
  assert.match(collector, /SEOUL_FOREIGN_PERIOD_LOOKBACK_DAYS = 62/);
  assert.match(collector, /1\/1000\/\$\{candidate\.ymd\}\/\$\{candidate\.tt\}\/\$\{code\}/);
  assert.match(workflow, /seoul_foreign/);
  assert.doesNotMatch(workflow, /^\s*schedule:/m);

  const probeStep = workflow.split("- name: Probe integrated Seoul city-data contract (read only)")[1]
    ?.split("- name: Run bounded one-shot import")[0] ?? "";
  assert.match(probeStep, /inputs\.sources == 'probe_seoul_citydata_contract' && inputs\.confirm == 'PROBE'/);
  assert.match(probeStep, /scripts\/probe-seoul-citydata-contract\.ts/);
  assert.match(probeStep, /SEOUL_OPEN_DATA_KEY/);
  assert.doesNotMatch(probeStep, /CLOUDFLARE|D1|DATA_GO_KR_SERVICE_KEY/,
    "the read-only contract probe must never receive a database or unrelated provider credential");

  // The Itaewon source probe reads Seoul and data.go.kr, so it gets those two
  // provider keys and nothing that could write.
  const itaewonProbe = workflow.split("- name: Probe the Itaewon source values (read only, writes nothing)")[1] ?? "";
  assert.match(itaewonProbe, /inputs\.sources == 'probe_itaewon_sources' && inputs\.confirm == 'PROBE'/);
  assert.match(itaewonProbe, /scripts\/probe-itaewon-sources\.ts/);
  assert.doesNotMatch(itaewonProbe, /CLOUDFLARE|D1_|- name:/,
    "the Itaewon probe is the last step and never receives a database credential");

  const rejected = spawnSync(process.execPath, ["--import", "tsx", "scripts/import-oneshot.ts"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, RPK_ONESHOT_CONFIRM: "NO" },
    encoding: "utf8",
  });
  assert.notEqual(rejected.status, 0);
  assert.match(`${rejected.stdout}${rejected.stderr}`, /oneshot_not_confirmed/);
});

test("production keeps operational logs without per-request logs or URL query strings", async () => {
  const config = JSON.parse(await readFile("wrangler.production.jsonc", "utf8"));
  const settings = config.env.production.observability ?? config.observability;
  assert.equal(settings.enabled, true);
  assert.equal(settings.redact_query_string, true);
  assert.equal(settings.logs.enabled, true);
  assert.equal(settings.logs.invocation_logs, false);
  assert.equal(settings.traces.enabled, false);
});
