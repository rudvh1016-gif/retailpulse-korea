import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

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

export async function submitRelease({ sha, paths, key }, request = fetch) {
  const options = { redirect: "error", signal: AbortSignal.timeout(12000) };
  async function read(path) {
    const response = await request(origin + path, options);
    if (response.status !== 200) throw new Error("IndexNow preflight unavailable");
    return response.text();
  }
  const build = JSON.parse(await read("/api/build"));
  if (build.sha !== sha || build.dirty !== false || await read(`/${key}.txt`) !== key) {
    throw new Error("IndexNow deployment not verified");
  }
  const sitemap = await read("/sitemap.xml");
  const urlList = paths.map(path => origin + path);
  if (!urlList.every(url => sitemap.includes(`<loc>${url}</loc>`))) throw new Error("URL not listed");
  const response = await request("https://api.indexnow.org/indexnow", {
    ...options, method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(origin).hostname, key, urlList }),
  });
  return response.status;
}
