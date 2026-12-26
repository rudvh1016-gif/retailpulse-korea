# KORETAIL Runbook

## Cloudflare staging connection

1. Never paste a Cloudflare token into chat or a repository file.
2. Use the GitHub `staging` Environment for staging secrets and variables; use the separate `production` Environment for production.
3. Create the staging D1 first and replace only the staging placeholder ID in `wrangler.production.jsonc`.
4. Apply `npm run db:migrate:staging`, then manually run **Deploy Cloudflare → staging**.
5. During this hosting phase, verify only site health, locale routing and staging noindex behavior. Do not connect external source API keys yet.
6. `ENABLE_PRODUCTION_COLLECTOR` must remain absent or `false`; `RPK_RETAIN_FLIGHT_CHANGE_HISTORY` must remain absent or `false`.
7. Connect and verify the final `.com` before starting source API integration. Hosting Worker/D1 preparation is not permission to start data collection.

## Manual one-shot data import

1. **One-shot Data Import → Run workflow** performs a single bounded import of the selected verified sources into Production D1. It has no schedule and is not the recurring collector.
2. Type `IMPORT` in the confirm input; without it the run refuses to write. The exact source `probe_seoul_citydata_contract` with confirmation `PROBE` is the read-only S1 structure check: it receives no D1 token and never imports.
3. Choose sources from `seoul_realtime,seoul_sales,store_dynamics,weather,events,airport_congestion,airport_congestion_t2,airport_passenger_forecast,airport_flights`. Sources whose keys are still blocked report `NEEDS_KEY`/`ERROR` and write nothing except their source-health status.
4. Writes are changed-only idempotent upserts against unique semantic keys; re-running the same import produces zero changed rows.
5. Verify afterwards with `/api/health` and `/api/live/summary` (source statuses, latest timestamps) — never by editing data. `seoul_realtime` must show both `SEOUL_CITYDATA_PPLTN` and `SEOUL_CITYDATA_CMRCL`; one being healthy never hides failure in the other.
6. The recurring scheduler stays gated behind `ENABLE_PRODUCTION_COLLECTOR` and separate owner approval.

For the first Store Dynamics import, select only `store_dynamics`. A successful
run must report three exact areas and `OFFICIAL_HISTORICAL`; immediately repeat
the same selection and require zero changed rows. Then verify each area in
`/api/live/summary`, the `SEOUL_STORE_DYNAMICS` health row, the isolated Edge
Cache MISS → HIT transition, and the measured summary `rows_read`. An empty,
malformed, or mismatched provider response is a failure and must never be
treated as zero stores.

## Site does not open

1. Open GitHub → Actions → latest CI and Deploy Cloudflare runs.
2. If CI is red, open the first failed step; do not rerun deployment until CI is green.
3. In Cloudflare → Workers & Pages → `retailpulse-korea-production`, check the latest deployment and logs. This is a legacy-compatible technical resource name, not the public brand.
4. If only the domain fails but `workers.dev` works, check the custom domain DNS/SSL state.

## API data does not arrive

1. Open `/api/health`; confirm app, database and source statuses.
2. In Cloudflare Worker logs, look for the source ID and error category, not the secret URL.
3. Check that the source key exists in Worker Settings → Variables and Secrets.
4. Confirm official quota/maintenance. Keep the UI STALE or MISSING; never type in replacement numbers.
5. For collector failures, read only the bounded fields `failureClass`,
   `causeCode`, `httpStatus`, `attempts`, `elapsedMs`, `retryExhausted` and
   `providerSignal`. Never copy an authenticated URL into an issue or chat.
   The three answers that need different actions:
   - `failureClass=AUTH` (HTTP 401/403, data.go.kr 20/21/30–33): the key may
     not use that service. Nothing is retried; the owner checks the service's
     활용신청 (status 승인, 활용기간) on data.go.kr. Do not re-run to "fix" it.
   - `failureClass=NO_DATA` (resultCode 03): the provider answered with no
     rows. Last-good rows stay with their own times; the next scheduled window
     looks again. A W1 run that is entirely NO_DATA is green with a warning.
   - `failureClass=TIMEOUT|NETWORK` or `httpStatus=5xx`: transient, already
     retried within its bound; the next window or fresh runner repairs it.
   A green run is not "all data fine": read its warning annotations and
   `/api/health` source statuses (see docs/DATA_SOURCES.md, "Collection
   failure classes").
6. `retryExhausted=true` means the current natural run failed after the
   bounded recovery window. Do not rerun A1 by hand; keep last-good data and
   let the next authoritative schedule recover automatically. For the daily
   A1 scan the first window is 00:07 KST (`collect-airport-recovery.yml`, up
   to 3 fresh-runner attempts × 125 requests), and the 06:07 KST daily group
   rescans once (125). GitHub schedule times are nominal; runs can start
   hours late. A 01:15–03:00 KST A1-only fallback (`collect-realtime.yml`
   `airport_midnight_recovery`, ≤125 inside the shared rolling 500) runs only
   when the `RPK_CENTRAL_RECOVERY_*` Variables allow it and A1 source health
   is LIVE/STALE with no auth/429/schema veto; after an A1 ERROR it stays
   blocked by design. A manual `Collect Production Data` run is a further
   scan on top of a 500-call day; use it only when every scheduled window
   failed.

## Site feels slow

1. Run `site-smoke.yml` and read the timestamps: `/ko`… page lines should be
   tens of milliseconds apart; the uncached `api /api/live/summary` line
   should follow `api /api/health` within about half a second. Seconds there
   means the D1 read path has regressed to more than one round trip — check
   that `summarizeLiveSummary` still reads through `readGroups` and that
   `tests/summary-round-trips.test.mjs` passes.
2. Run `production-visual-check.yml` and read `AIRPORT_MOBILE_TIMING`:
   `summary[].duration` is the API, `dataReal` is when the airport numbers
   appeared. If the API is fast but `dataReal` is late, the cost is JavaScript
   download/hydration on the phone, not the database.
3. Do not add a paid plan, a cache TTL that outlives the data's freshness
   rule, or a runtime provider call to make a page faster.

## GitHub Action fails

1. Open the failed job and first red step.
2. CI failure means code is not released. Fix it on a branch and rerun.
3. Deploy failure with green CI usually means Cloudflare token, account ID, origin or permissions.
4. For collection, use **Collect Production Data → Run workflow** only after `ENABLE_PRODUCTION_COLLECTOR=true` and all collector secrets exist.
5. If the repository has had no activity for 60 days, confirm scheduled workflows are still enabled. Never backdate `retrievedAt` to a missed nominal schedule.

## D1 quota or migration issue

1. Open Cloudflare → D1 → Metrics and check rows read/written and storage.
   Production health also reads query metadata for DB and A4_OVERFLOW_DB.
   Review both storage levels separately. At 95% the verdict is EMERGENCY
   even when the other database or the account has plenty of space.
   Missing measurements stay UNKNOWN. The inspection does not delete data.
2. At high usage, reduce collector frequency and stop nonessential collection.
3. Before a migration, confirm the Free plan Time Travel window; restore if the migration damages data.
4. Never delete the database to fix a schema problem without an export/recovery check.
5. At 70% record NOTICE. At 85% disable change history/optional backfills. At 95% stop noncritical collection and show DEGRADED/PAUSED.
6. Never delete immutable prediction or outcome rows to recover space.

## Domain fails

1. Confirm the domain exists in the user’s Cloudflare account.
2. Check Worker → Settings → Domains & Routes → Custom Domain.
3. Pick one canonical host (apex or `www`) and permanently redirect the other.
4. Verify HTTPS, `/ko`, `/en`, `/zh`, `/ja`, `/sitemap.xml` and `/robots.txt` while signed out.

## Recovery rule

Do not change production data manually to make a chart look normal. If live collection fails, show the last timestamp as STALE and keep official historical data available.

## Trigger-only scheduler rollback

Realtime, Forecast and Weather each have one authoritative Cloudflare alarm.
Rollback is atomic: remove that exact Cron from `wrangler.production.jsonc`
and restore the matching GitHub `schedule:` block in the same Green PR/deploy.
Never operate both paths together. No D1 migration or data rollback is part of
this procedure.

## Operational context and forecast maintenance (Sept5)

- Existing Seoul realtime Actions also collects category/environment fields from
  its existing3responses. No new upstream endpoint or Cron for this expansion.
- After18KST the same runner saves next-day population reference forecasts and
  matches previous outcomes. Missing enough same-weekday data => COLLECTING;
  no recent observation => wait for next run, not invented values.
- Existing A1 runner also refreshes compact airline/country daily aggregates for
  last29days only when collector-run evidence proves a completed bounded scan.
  Comparisons describe collected flight records, not a whole-day operational census.
- Korean holidays use the reviewed KASA annual calendar for 2026–27.
  KASI is retired. Do not rotate a key or import a month to clear its old
  incidents. Production health keeps those under phase2.retiredHolidayIncidents.
  Follow the calendar renewal checks before the reviewed window ends.
- Context snapshots90days (max400pruned/day); forecast/input/outcome/aggregate
  history preserved. A5 aggregate revision archive is immutable and starts at
  migration; old historical source-issued versions cannot be reconstructed.
  `retrieved_at` is when we received a version, not provider issue time.
- Before every production migration, Deploy Cloudflare records a D1 Time Travel
  bookmark. Free recovery window7days. Bookmark acquisition is not a restore drill.
  Never run a production restore just to test: it rewinds canonical records.
  Keep the workflow log/time/bookmark for recovery within that window.
- Long-term canonical history stays in D1. No public GitHub dump of database rows,
  no new paid storage, no claim that this supplies an off-account long-term backup.

## Automatic production deployment (2026-09-09 KST)

Owner requested removal of the recurring manual deployment step. Deploy Cloudflare now follows successful CI for pushes to main. It deploys the exact tested revision, rejects outdated revisions, and retains environment protection, serialized deployments, D1 recovery bookmark and migration checks. Failed CI and pull-request/fork runs never deploy. Existing manual staging/production controls remain available.

Observe CI, then Deploy Cloudflare, then verify koretaildata.com. A merge alone is not a deployment success. If deployment fails, inspect its failed step; fix the cause and merge through CI. To disable automatic releases, remove only the workflow_run trigger from deploy-cloudflare.yml; retain manual deployment. No credentials, collectors, paid services, or environment approval settings were changed.

## Collector handoffs (2026-12-12)

For realtime, weather and the daily flight scan, inspect the structured source
lines and the successor job. A warning with "retry pending" records an ERROR
in the first attempt and delegates that work. The successor must succeed.
A failed, incomplete or skipped retry stays red, except a weather recovery
whose same issuance is already complete in D1. A primary PARTIAL or NO_DATA
still carries a warning. Check freshness independently of the workflow badge.

- A4 hands off only a first-request connect timeout. The cycle remains
  serialized and allows one request per affected terminal on one fresh runner.
- W1 keeps four sequential grids and a 15s client deadline with failure phase
  diagnostics. Per grid the primary uses up to 2 + 1 requests, each recovery
  up to 2 + 2 + 3. At eight primary and sixteen recovery windows, the
  conservative ceiling is 544 requests/day before manual runs. No new alarm.
  Never treat a new issuance as the repair of the old one.
- A1 rejects a changed totalCount and discards all pages. Only this specific
  pre-write failure can restart the daily scan once, from page one for the
  same KST date. A new atomic reservation of 125 must fit the shared 500
  rolling limit. A denied reservation does not prove recovery. Other sources
  and supplemental context are not repeated.
- An inconsistent active-run count gets one extra GitHub read per affected
  status. A still incomplete snapshot stops midnight collection.
- Shilla non-HTML responses stay BLOCKED. Preserve verified prices, release the
  response body, and respect the 24h guard or a longer Retry-After. Inspect
  CONTENT_TYPE_MISMATCH before investigating selectors. Never bypass the guard.

No new credentials. The flight, congestion and weather APIs use
DATA_GO_KR_SERVICE_KEY directly. Local health cannot certify live D1 usage
or provider quota. Roll back the workflow and collector changes together.

Customs RSS can retry on a fresh runner only if a connection timed out
during the eight initial index reads, before any article or storage operation.
The 28-request limit includes both runners. A retry can read fewer articles.
HTTP refusals, parser errors and article failures do not restart collection.

### Passenger forecast runner recovery

The hourly A5 job and its recovery window keep their existing three-attempt
limit and minimum 10-second delay. A transient failure on every requested day
with no rows or writes hands off to the next runner. Look for the original
ERROR in the attempt log and ledger. A retry crossing midnight KST stops
before calling the provider. Only complete, current coverage or a recovery
plan that verified both days as already healthy can finish a retry successfully.
Partial data, throttling, deferred requests and storage failures do not delegate.

### 무료 D1 일일 정리와 이력 검증

매일 한국 시각 09시 37분에 기존 Collect Realtime Signals 요청 한 건이 `daily_storage`를 함께 시작한다. 무료 사용량이 초기화되는 UTC 00시 이후의 첫 00시 37분 신호다. 공항 수집은 이 작업을 기다리지 않는다. Collect Production Data의 별도 정리 단계는 제거했다.

- Worker는 예약 시각만 전달한다. 기존 Cron 5개와 하루 168회 호출을 유지한다. GitHub Actions에서 main의 첫 실행, 날짜와 시각, 90분 유효기간, 운영 수집 스위치를 확인한다. 수동 실시간 수집은 시각 입력란을 비워 둔다.
- 기존 `production-collector` 잠금 안에서 이력을 먼저 검증하고 서울 데이터를 정리한다. 원본을 지울 수 있는 날씨는 15일 이상 지난 발표일 중 하루분으로 제한한다. 복구 지점, 압축 해제 후 전체 값 대조, 최신 예보 보호와 당일 처리 기록을 유지한다. 항공·여객 원본과 조회 경로는 변경하지 않는다.
- 해당 신호가 빠지거나 계정 사용량을 알 수 없으면 정리 성공으로 기록하지 않는다. Actions의 `daily_storage`와 두 단계의 처리 내역, 전후 여유 공간을 확인한다. 실시간 전체 수집 재실행으로 정리를 반복하지 않는다.

수동 점검은 main의 Retired Seoul storage에서 기본 inventory로 실행한다. apply는 같은 production-collector 잠금과 UTC 장부를 사용한다. RPK_RETIRED_SEOUL_CLEANUP을 false로 바꾸면 쓰기를 중지한다.

- 계정 당일 집계가 없거나 읽기 350만 행 초과 또는 쓰기 7만 행 이상이면 삭제하지 않는다. 남은 쓰기에서 3만 행을 유보하고 일 최대 4만 행을 인덱스와 장부를 포함한 보수적 상한으로 사용한다.
- 기존 일자 키에 최대 8천, 같은 일자 /additional 키에 최대 3만 2천을 배정한다. 각 묶음은 별도의 Time Travel 북마크와 원자적 장부 기록이 필요하다. 재실행은 이미 잡은 몫을 다시 쓰지 않는다. 이전 버전으로 처리한 날에도 추가 몫만 사용할 수 있다.
- 정기 실행에서 추가 구간을 처음 처리한 뒤에도 주 DB가 95% 이상 찼다면, 종료된 서울 혼잡 예보만 한 묶음 더 정리할 수 있다. 추가 구간의 32,000회 안에서 D1이 확인한 쓰기를 빼고 남은 한도로 다시 계획한다. 기본 구간의 8,000회는 재사용하지 않는다.
- 계정 사용량과 스키마를 다시 확인한다. 읽기 300만 회와 쓰기 39,500회에서 이번 실행의 실측치까지 보수적으로 차감하고 새 복구 지점을 받는다. 같은 실행이 방금 기록한 /additional 키와 일치해야 /additional/final 복구 기록과 정리를 함께 처리할 수 있다. 수동 실행이나 재시도는 이 잔여분을 쓰지 않는다. 기존 두 구간과 동일하게 응답이 불명확하면 중단한다.
- lib/retired-seoul-cleanup.ts의 종료된 11개 전용 테이블과 area_data_coverage의 네 지역만 대상이다. 공항, 지하철 승하차, 예측 원장과 결과는 유지한다. 잔여 표본이 없으면 쓰기 없이 종료한다. 실행 요약에서 논리 삭제, D1 과금 대상 쓰기와 실제 확보 바이트를 구분한다.

### 출국장 통신 장애와 D1 확인

- 첫 요청이 응답 헤더를 받기 전에 연결 시간 초과로 끝난 경우에만 해당 터미널을 기존 재시도 작업으로 넘긴다. 이때 첫 수집의 요청 횟수는 1이어야 한다. 새 실행 환경에서 첫 페이지를 최대 두 번 요청한다. 일시적인 실패 뒤 T1은 2초, T2는 5초에 무작위 지연을 더해 기다린다. 공급자가 요구한 대기 시간도 지킨다. 인증 실패와 429는 즉시 중단한다.
- 수집 실패는 ERROR로 남긴다. 직전 정상값이 있으면 lastGoodPreserved=true가 기록된다. 보조 DB에서는 발행 기록과 저장 내용의 해시를 검증한다. 주 DB에서는 터미널별 최신 관측을 확인한다. 검증 실패는 unverified로 표시한다. 기존 관측 시각을 갱신하거나 과거 자료를 최신값으로 처리하지 않는다.
- 용량 확인은 각 DB에서 SELECT 1의 size_after를 읽는다. 연결 장애, 서버 오류 또는 값 누락 시 해당 DB만 한 번 더 확인한다. 계속 확인할 수 없으면 UNKNOWN을 유지하며 정리 작업의 용량 검사를 통과하지 못한다.
- 기존 새벽 3시대 운영 기록 정리는 한 번에 변경 이력 3,000건과 수집 기록 1,000건까지만 살핀다. 그중 30일이 지난 항공편 변경 이력은 최대 1,500건, 90일이 지난 실행 로그는 최대 100건을 처리한다. 현재 발행된 T1과 T2 검증에 쓰이는 기록은 제외한다. 항공편 원본, 여객 예측, 공식 실적은 이 작업의 대상에서 제외한다.
