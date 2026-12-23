import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const origin = "https://koretaildata.com";

// An explicit trailer on the reviewed main commit, never a PR description,
// branch name, scheduler or a replay of the deployment.
export function releasePages(env, revision) {
  if (env.RPK_DEPLOYMENT_STAGE !== "production" || env.NEXT_PUBLIC_SITE_ORIGIN?.replace(/\/$/, "") !== origin ||
      env.GITHUB_ACTIONS !== "true" || env.GITHUB_EVENT_NAME !== "workflow_run" ||
      env.GITHUB_REF !== "refs/heads/main" || env.GITHUB_RUN_ATTEMPT !== "1") return null;

  const [sha, line, ...extra] = revision.trim().split(/\r?\n/);
  if (!line || extra.length || !/^[a-f0-9]{40}$/.test(sha)) return null;
  const paths = line.trim().split(/\s+/);
  if (paths.length > 10 || !paths.every(path => /^\/(?:service-guide|ko(?:\/[a-z0-9-]+)*)$/.test(path))) return null;
  return { sha, paths: [...new Set(paths)] };
}

export function prepareIndexNow(env) {
  if (env.RPK_DEPLOYMENT_STAGE !== "production" || env.GITHUB_ACTIONS !== "true") return null;
  const revision = execFileSync("git", ["log", "-1", "--format=%H%n%(trailers:key=IndexNow,valueonly)"], { encoding: "utf8" });
  const pages = releasePages(env, revision);
  if (!pages) return null;
  // Only the temporary, ignored build output contains this proof. Mask the
  // random filename before Wrangler can list uploaded assets in Actions.
  const key = randomBytes(24).toString("hex");
  console.log(`::add-mask::${key}`);
  writeFileSync(`dist/client/${key}.txt`, key, { flag: "wx" });
  return { ...pages, key };
}

// Only fixed stage names, reasons and HTTP codes may reach the deployment log.
// In particular, fetch errors can include the public proof URL or its contents.
export class IndexNowFailure extends Error {
  constructor(message, retryable = false) {
    super(message);
    this.retryable = retryable;
  }
}

async function verifyRelease({ sha, key }, urlList, request, report) {
  const signal = AbortSignal.timeout(8000);
  async function read(stage, path) {
    let response;
    try {
      response = await request(origin + path, {
        redirect: "error", cache: "no-store", signal, headers: { "Accept-Encoding": "identity" },
      });
      if (response.status === 200) return await response.text();
    } catch {
      const reason = signal.aborted ? "timeout" : response ? "body read failed" : "request failed";
      throw new IndexNowFailure(`${stage} ${reason}`, true);
    }
    const transient = [404, 408, 500, 502, 503, 504].includes(response.status);
    throw new IndexNowFailure(`${stage} HTTP ${response.status}`, transient && !response.headers.has("retry-after"));
  }

  const raw = await read("build", "/api/build");
  let build;
  try { build = JSON.parse(raw); } catch { throw new IndexNowFailure("build invalid JSON"); }
  if (build?.dirty !== false) throw new IndexNowFailure("build clean state unverified");
  if (build.sha !== sha) throw new IndexNowFailure("build revision mismatch", true);
  report("build verified");
  if (await read("proof", `/${key}.txt`) !== key) throw new IndexNowFailure("proof mismatch", true);
  report("proof verified");
  const sitemap = await read("sitemap", "/sitemap.xml");
  if (!urlList.every(url => sitemap.includes(`<loc>${url}</loc>`))) {
    throw new IndexNowFailure("sitemap missing release URL", true);
  }
  report("sitemap verified");
}

export async function submitRelease({ sha, paths, key }, request = fetch, { sleep = delay, report = () => {} } = {}) {
  const urlList = paths.map(path => origin + path);
  // The Worker and assets can propagate at different times. Each retry must
  // recheck the build as well. The single POST is outside this loop.
  const waits = [3000, 7000];
  for (let attempt = 0; ; attempt++) {
    try {
      await verifyRelease({ sha, key }, urlList, request, report);
      break;
    } catch (error) {
      if (!(error instanceof IndexNowFailure)) throw error;
      if (!error.retryable || attempt >= waits.length) {
        throw new IndexNowFailure(`${error.message}. No POST sent.`);
      }
      report(`${error.message}. Rechecking in ${waits[attempt] / 1000}s.`);
      await sleep(waits[attempt]);
    }
  }
  report(`POST starting for ${urlList.length} URLs`);
  const signal = AbortSignal.timeout(12000);
  try {
    const response = await request("https://api.indexnow.org/indexnow", {
      redirect: "error", signal, method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: new URL(origin).hostname, key, urlList }),
    });
    return response.status;
  } catch {
    throw new IndexNowFailure(`POST ${signal.aborted ? "timeout" : "request failed"}. Receipt unconfirmed. No retry.`);
  }
}
