# Official transfer forecast verification — 2026-09-08

Starting main: 28325cf9f5ab329e48eb0a3bfff82eb43d854f8e.
Existing branch fix/seoul-glance-transfer-truth retains 3f2d8eb and b61abded.

## Proven decision: Case A, arrival-based transfer security forecast only

Official service: https://www.airport.kr/ap_ko/883/subview.do
The page states daily 17:00 updates; departure D+2, arrival/transfer D+1.
Its `excelFrm` has no method attribute, so browser default is GET:

`https://www.airport.kr/pni/ap_ko/statisticPredictCrowdedOfInoutExcel.do?selTm=T1&pday=20260909`

Parameters: `selTm=T1|T2`; `pday=YYYYMMDD` is the requested SERVICE date,
not download/publication date. Both requests returned HTTP 200 without incoming
cookies, session, login, API key, or Referer on 2026-09-08 14:20 UTC (23:20 KST).
The response sets cookies but retrieval does not require sending them.
MIME: `application/x-msdownload; charset=UTF-8`.
Content-Disposition: T1 `attachment; filename=E20260909.xls;`; T2 `attachment; filename=E20260909T2.xls;`.
Actual format: OLE compound document / BIFF8 `.xls`, not HTML or XLSX.
The filename, request scope and workbook title/
transfer headers are validated together. Old document creation/save metadata are
TEMPLATE metadata and MUST NOT be used as publication timestamps.

Sheets, both files: 출국승객예고, 입국승객예고, 환승객예고,
출국노선별승객예고, 입국노선별승객예고1, 입국노선별승객예고,
출국셔틀트레인승강장예상인원, 입국셔틀트레인승강장예상인원, basedata.

The dated title in 출국승객예고 is 2026년 09월 09일 ... 국제선 승객 예고
(T2 explicitly has T2). The 환승객예고 sheet has 45 rows, 10 columns.
Only section 2, `보안검색대별 환승여객(도착기준)`, is collected:
- row 9 (1-based): T1 터미널 / 탑승동, or T2 제2여객터미널; column J 계.
- row 11: 환승객(명), official total in J11.
- row 15: 시간대별 환승 보안검색대별 환승여객.
- rows 19–42: 24 hourly bands, 0~1시 through 23~24시.
- row 43: 계, agreeing with J11 and all hourly/component totals.
- T1 components B/D/F/H = terminal east/west and concourse east/west.
- T2 components B/F = security A/B.

Verified service-date values in original-file fixtures: T1 559; T2 10,485.
These are OFFICIAL FORECASTS, despite the template using 실적(명) elsewhere.
The page and worksheet titles establish forecast meaning. They are NOT realised
transfer counts and NOT departing transfer counts.
Section 1 `예약환승객(전체)` has airline-specific figures and a different total;
it is deliberately NOT ingested, nor treated as an airport-wide unique count.
No airport total is stored or manufactured. No historical ratios are used.

## Owner-requested arithmetic display (2026-09-09)

The owner requested addition with component figures beneath the headline. The UI
now labels the result explicitly as an arithmetic sum of two forecasts, NOT an
official or deduplicated departing-passenger total. The concise visible note says
arrival basis / overlap unverified / not total departures. The original long Excel
explanation was removed from the briefing. A5 is called departure-hall forecast,
not “general passengers”. Both components must exist for the exact selected date;
all-terminal arithmetic requires both T1 and T2. Missing, duplicate, invalid, or
partial inputs produce no sum. Only presentation changes: no collector, storage,
history, official forecast chart, or comparison is changed. Additional provider
calls, DB reads/writes, paid APIs, runtime LLM calls: zero.

## No combined departing total

Arrival-based transfer security and departure-hall use have different temporal
and population bases. The workbook mentions transfer effects on reservation vs
hall counts but does not prove all six non-overlap/scope conditions for adding
A5 to transfer security. Therefore no official combined departing total, even for the same service date.
The separately labelled arithmetic display above is not such a total.
T1/T2 remain individually visible in the all-terminal view.

A5 label: 금일 출국장 공식 예상 승객 / 선택일 출국장 공식 예상 승객.
Scope: 인천공항 출국장 이용 예상 기준 · 내·외국인 구분 없음.
Visible limitation: 현재 사용하는 공개 승객예고 API에는 환승객 별도 예고 수치가
포함되지 않아 환승객을 합산한 전체 출발 여객 수는 아닙니다.
Excel label: 환승 보안검색 이용 예상 · 도착 기준.

## Production operation and cost

The transfer workflow runs on four existing Worker-triggered realtime dispatches:
08:22/08:37/10:07/14:07 UTC = 17:22/17:37/19:07/23:07 KST. There is no separate
GitHub schedule for transfer. The final slot reserves an evening opportunity for
publication delay or runner outage without adding requests. The same Actions
concurrency group serializes manual main runs, deployment bootstraps and tagged slots.
Before 17:00 KST, a bootstrap requests today's service date. From 17:00 the
target is tomorrow. All timestamps reflect the actual run, never the nominal alarm.
This reuses the existing GitHub runner → pinned Production D1 REST architecture,
source_health model, and changed-row/storage-write counters. A separate workflow
is needed for the isolated Python BIFF reader; A5's hourly runner is unchanged.
No paid API, LLM, owner device, manual download or daily chat.
Recurring ChatGPT/Claude/Gemini/LLM calls and tokens: ZERO.

Each run reads up to two service-date rows and a source-health row by indexed keys.
A successful repair verifies up to two stored rows before publishing LIVE.
A healthy run makes zero provider requests and zero writes. A normal first run
downloads at most two files. Network and HTTP 5xx failures get at most three
attempts per missing terminal per run. The four scheduled slots therefore still
bound workbook fetch attempts to 24 per day before any separate manual or deployment runs.
HTTP 202/204 wait for a later slot. Redirects, HTTP 4xx including 429, and schema
failures lock the affected terminal for that service date pending review.
No silent cell fallback.
D1 stores separate date/terminal rows in airport_transfer_forecast; no pruning,
backfill, estimates, fabricated terminal splits, or unknown→zero conversion.
published_at stays NULL because exact file publication time is not supplied.
retrieved_at and SHA256 retain provenance; values are changed-only, with prior
service dates preserved. Summary adds one indexed, two-row read in the same batch.

Direct unauthenticated retrieval was verified for both real files; this is not a
long-term availability guarantee. Network/schema failures remain visible through
source_health and failed Actions runs, while last-good rows stay available.
Fixtures preserve exact original bytes encoded as gzip + base64, with no authored values.

## 2026/12/20 환승 예보 점검과 복구

공항공사 [T1](https://www.airport.kr/pni/ap_ko/statisticPredictCrowdedOfInoutExcel.do?selTm=T1&pday=20261220)과 [T2](https://www.airport.kr/pni/ap_ko/statisticPredictCrowdedOfInoutExcel.do?selTm=T2&pday=20261220)의 도착 기준 환승 보안검색 예보는 각각 392명과 11,148명이다.
[공개 자료](https://koretaildata.com/api/live/summary?date=2026-12-20)의 두 행도 같았다. [배포 후 수집](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/50490270374) 시각은 12/19 21:59 KST다. 이날 관측한 [예약 실행](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/50496522462)은 23:04 KST에 생성됐다.
9/13부터 queued인 #34748751924의 job과 artifact는 각각 0건이었다. 이후에도 다른 실행은 완료됐다. 이 기록이 실제 수집을 막았다는 증거는 없다.

### 점검 순서

1. `node --import tsx scripts/check-transfer-coverage.ts 2026-12-20`처럼 서비스 날짜로 조회한다. 날짜를 생략하면 한국 시간 17시 전에는 오늘, 17시부터는 내일을 조회한다. 공항 엑셀을 다시 받거나 DB를 수정하지 않는다.
2. COMPLETE는 두 터미널 각각 해당 날짜의 정수 한 건과 전날 17시부터 점검 시점 사이의 수집 시각이 확인된 상태다. 0명도 유효하다. NOT_DUE는 발표 전, AWAITING_COLLECTION은 마지막 확인과 공개 캐시 반영을 기다리는 시간이다.
3. UNVERIFIED는 조회·응답 검증 실패다. 빈 예보로 단정하지 않는다. 마지막 실행과 공개 캐시 반영 시간을 고려해 당일 00:10 KST가 지나도 한쪽 이상 비었으면 REVIEW_IN_ACTIONS에 해당 터미널만 표시한다. 이 두 상태와 INVALID_DATE는 로컬에서 종료 코드 1로 구분한다.
4. 이 점검은 사용자에게 대기·누락·복구 알림을 보내지 않는다. 외부 점검도 자동 실행을 추가하지 말고 같은 원칙을 따른다. GitHub의 Collect Realtime Signals → transfer_forecast / collect 단계와 별도 배포 후 실행 기록을 대조한다. 실패 원인과 원본 검토가 필요한 잠금은 운영 기록에 남긴다.

### 예약과 데이터 보존

- 기존 Worker의 168회 정상 일일 호출 중 17:22, 17:37, 19:07, 23:07 KST 네 건에만 예약 시각을 담는다. Worker에는 수집·DB 접근을 추가하지 않는다. 별도 GitHub 환승 cron은 함께 제거한다. 앞 세 번의 예약은 15분 동안 유효하다. 마지막 23:07 예약만 당일 자정 직전까지 허용하고 다른 날의 예약과 잘못된 시각은 거부한다.
- 정시 확인, main 수동 실행, 배포 성공 후 확인은 같은 production-collector-transfer 잠금을 사용한다. 다른 수집 작업의 성공을 기다리지 않는다. 동일 날짜의 두 행과 상태가 모두 정상이면 원본 요청과 쓰기는 0건이다. 두 행을 저장한 직후 작업이 끊겼다면 다음 확인 때 원래 수집 시각으로 상태만 복구한다. 영구 검토 잠금은 해제하지 않는다.
- 일시 오류는 다음 유효 실행 때 빠진 터미널만 다시 확인한다. 파일 서식·날짜·터미널 불일치 등은 그 날짜·터미널에 잠그고 다른 터미널은 처리한다. 터미널명이 없는 기존 영구 잠금은 그대로 보존한다.
- 운영 확인은 변경 버전의 Worker 배포 후 첫 네 시각의 실행 기록과 공개 자료로 한다. 되돌릴 때는 먼저 Worker가 예약 시각을 보내지 않는 버전을 배포하고, 이후 기존 GitHub 예약을 복구한다. 종료되지 않은 작업을 강제로 중복 실행하지 않는다.
