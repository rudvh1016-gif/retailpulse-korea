import {writeFileSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import { spawnSync } from "node:child_process";
import { readCloudflareConfig } from "./validate-cloudflare-environment.mjs";
import { IndexNowFailure, prepareIndexNow, submitRelease } from "./release-indexnow.mjs";

const checkpointKey=process.env.CHECKPOINT_SOURCE_KEY;
delete process.env.CHECKPOINT_SOURCE_KEY;
const stage = process.env.RPK_DEPLOYMENT_STAGE?.trim();
if (stage !== "staging" && stage !== "production") {
  console.error("RPK_DEPLOYMENT_STAGE must be staging or production.");
  process.exit(1);
}

function run(command, args, extraEnv = {}) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// The Cloudflare Vite plugin selects its environment at build time. Wrangler
// then deploys that exact environment. Keeping both selectors identical avoids
// building staging and accidentally uploading it as production (or vice versa).
run("npm", ["run", "validate:cloudflare-env"]);
run("npm", ["run", "build:production"], { CLOUDFLARE_ENV: stage });
const config = await readCloudflareConfig();
if (stage === "production" && config.env.production.d1_databases.some(entry => entry.binding === "A4_OVERFLOW_DB")) {
  const args = ["--no-install", "wrangler", "d1", "migrations"];
  const standby = ["A4_OVERFLOW_DB", "--remote", "--config", "wrangler.production.jsonc", "--env", stage];
  run("npx", [...args, "apply", ...standby]);
  run("npx", [...args, "list", ...standby]);
  run("npx", ["--no-install", "wrangler", "d1", "execute", ...standby,
    "--command", "SELECT EXISTS(SELECT 1 FROM a4_generation LIMIT 1) AS has_generation", "--json"]);
}
let notification;
try {
  notification = prepareIndexNow(process.env);
  if (notification) console.log("IndexNow proof prepared in the static asset directory.");
} catch {
  console.warn("::warning::IndexNow preparation failed. No notification will be sent.");
}
// All schema actions continue to use the original pinned config.
if (stage === "production") run("node", ["--import", "tsx", "scripts/resolve-history-bindings.ts"]);
const deployConfig = stage === "production" ? "wrangler.history.generated.jsonc" : "wrangler.production.jsonc";
// Never include the key in build inputs, the repository or command arguments.
const secretArgs=[];
if(stage==="production"&&checkpointKey){
 const file=join(tmpdir(),randomUUID()+".json");
 writeFileSync(file,JSON.stringify({CHECKPOINT_SOURCE_KEY:checkpointKey}),{flag:'wx',mode:0o600});
 process.once('exit',()=>unlinkSync(file));
 secretArgs.push('--secrets-file',file);
}
run("npx", ["--no-install", "wrangler", "deploy", "--config", deployConfig, "--env", stage,...secretArgs], {
  CLOUDFLARE_ENV: stage,
});
if (notification) {
  try {
    const status = await submitRelease(notification, fetch, {
      report: message => console.log(`IndexNow ${message}`),
    });
    const prefix = [200, 202].includes(status) ? "" : "::warning::";
    console.log(`${prefix}IndexNow HTTP ${status} for ${notification.paths.length} URLs. Indexing unverified.`);
  } catch (error) {
    // Avoid logging request URLs or response bodies that may carry the key.
    const detail = error instanceof IndexNowFailure ? error.message : "Unexpected error. Receipt unconfirmed.";
    console.warn(`::warning::IndexNow ${detail}`);
  }
}
