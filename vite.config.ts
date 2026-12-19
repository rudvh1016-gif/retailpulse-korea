import vinext from "vinext";
import { defineConfig } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { sites } from "./build/sites-vite-plugin";
import {readBuildRevision} from './scripts/build-revision.mjs';
import { rscSecurity } from './build/rsc-security-plugin';

function browserGroup(name: string, modules: string[]) {
  return {
    name,
    test: new RegExp('/(?:app|lib)/(?:' + modules.join('|') + ')\\.tsx?$'),
    minSize: 0,
    includeDependenciesRecursively: false,
  };
}

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

const localBindingConfig = {
  main: "./worker/index.ts",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async () => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    // These verification tokens are intentionally public HTML metadata.
    // Bake only this allowlist into the Worker; arbitrary server secrets stay out.
    define: {
      'process.env.KORETAIL_BUILD_REVISION': JSON.stringify(JSON.stringify(readBuildRevision())),
      'process.env.GOOGLE_SITE_VERIFICATION': JSON.stringify(process.env.GOOGLE_SITE_VERIFICATION?.trim() ?? ''),
      'process.env.NAVER_SITE_VERIFICATION': JSON.stringify(process.env.NAVER_SITE_VERIFICATION?.trim() ?? ''),
    },
    // Bundle small helpers by the views that use them. Do not pull in
    // transitive dependencies from lazy views or change server chunks.
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  browserGroup('site-shared', [
                    'live-summary', 'summary-refresh-policy', 'summary-recheck', 'read-stored-json', 'kst',
                    'navigation-icon', 'glance-icons', 'glance-slots', 'change-rate', 'display-date', 'motion',
                    'business-preferences', 'business-hours', 'industry-ids', 'airport-scope-preference',
                    'official-calendar-client', 'update-notice-preference', 'concise-explainer', 'passenger-copy',
                    'month-range-picker', 'personal-analytics', 'analytics-consent', 'analytics-default',
                    'local-text', 'personal-choices', 'personal-preferences', 'product-scope', 'demand-presentation',
                  ]),
                  browserGroup('calendar-support', [
                    'holiday-list', 'airport-focus-data', 'airport-brief-plan', 'korean-school-vacations',
                    'korean-vacation-context',
                  ]),
                  browserGroup('flight-controls', [
                    'flights-client', 'airport-flight-scope', 'use-prepared-month', 'primed-month-reads',
                    'gate-picker', 'airport-gate-regions', 'use-airport-hash-reveal',
                  ]),
                  browserGroup('airport-overview', [
                    'airport-zone-shares', 'airport-wait-snapshot', 'shift-visibility', 'airport-focus-copy',
                    'airport-passenger-stats-client', 'stored-read-cache', 'airport-queue-heat',
                  ]),
                ],
              },
            },
          },
        },
      },
    },
    server: {
      host: "0.0.0.0",
      allowedHosts: ["terminal.local"],
      ...(isCodexSeatbeltSandbox
        ? { watch: { useFsEvents: false, usePolling: true } }
        : {}),
    },
    plugins: [
      vinext(),
      rscSecurity(),
      sites(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: localBindingConfig,
      }),
    ],
  };
});
