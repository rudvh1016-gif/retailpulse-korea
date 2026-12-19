# Briefing density and next-day departure schedules

## 2026/12/20 자정 전 공식 예정표 확인

기본 수집은 기존 A1 전체 조회에서 미래 날짜별로 저장한 예정표를 사용한다. 새로 추가한 점검은 이 문서의 초기 ‘추가 조회 없음’ 방침 중 실제 누락과 터미널 누락에만 예외로 적용된다.

- KST 21:00 이상 23:30 미만, 기존 실시간 작업의 `airport_today_coverage`가 D+1 한 행을 읽는다. 날짜·운항편·시각으로 기존 A1 식별자를 다시 계산해 날짜 혼입과 중복을 걸러낸다. T1 본관·탑승동·T2·위치 미확인 편수와 실제 수집 시각을 운영 로그에 구분해 남긴다. 정상 저장본에는 추가 공급자 호출과 쓰기가 없다.
- D+1이 비어 있거나 T1 본관·탑승동·T2 중 한 곳이라도 없을 때만 `airport_tomorrow_recovery`에 날짜를 전달한다. 자료를 읽을 수 없거나 검증에 실패하면 누락으로 간주하지 않는다. 승인 변수·실행 변수·main 첫 실행·공급자 상태·기존 작업 목록·사용량이 모두 확인돼야 한다.
- 일일·새벽 수집과 같은 `production-collector` 잠금 안에서 재검사한다. 기존 24시간과 여유 30분의 500회 원장에 `a1-next-schedule-YYYY-MM-DD`를 한 번만 예약한다. 125회 이내에서 완료하고 다음 자정 수집에 최소 125회의 여유가 있을 때만 시작한다. 완료하면 실제 시도 횟수로 정산하고, 중단 시 전체 예약을 유지한다. 추가 타이머와 유료 호출은 없다.
- 원본은 기존 A1 전체 페이지의 건수·중복 검증을 그대로 거친다. 내일 자료만 분리하고 세 구역 모두 확인 후 저장한다. 같은 날짜를 다시 읽어 검증한 경우만 `RECOVERED`이다. `READY`는 이 날짜의 예정표가 확인된 상태이며 당일 관측이나 향후 운항을 보증하지 않는다. 원본 미발표·할당량 부족·중단 시 기존 자료와 관측 시각을 보존한다.
- 운영 확인은 `Collect Realtime Signals`의 `airportNextSchedule` 결과와 공개 API 날짜별 예정표를 대조한다. 자정 이후 실제 수집값으로 바뀌는지는 별도로 확인한다.

Starting main: `8d02fb1e91f85b91812d2ca4138f281a63419ee1` (fetched, PR 163 inspected).

The owner's screenshot shows 31 T2 departures because the personal briefing used
the A3 duty-free-linked seasonal subset. The full bounded A1 scan already reads
D+1 records but discarded them. That subset is not an airport-wide total.

## Decision and truth boundaries

Retain only D+1 from the existing complete A1 scan as one replaceable date
snapshot in `airport_departure_schedule`. Keep observed `airport_flights` and
immutable predictions/outcomes untouched. Prefer the date snapshot for a future
briefing; identify it as official scheduled departures subject to change. Until
it exists, show the whole schedule as pending and label A3 as a partial duty-free
subset. The old statement that A3 owns all future semantics is superseded here:
A3 remains separate and available only as a partial fallback.

No provider endpoint, request parameter, API call, retry budget or scheduler was
added. The early/daily A1 windows populate D+1 during their next normal scan.
Do not force an extra scan merely to populate this table: preserve the existing
daily provider budget. Production counts require observing a successful scan;
local fixtures cannot establish the actual next-day number.

## Applicable hybrid audit

- Collection stays in Actions; Worker adds one indexed date lookup inside the
  existing single D1 batch, bounded to one snapshot and 2,000 physical flights.
- JSON is at most 500,000 characters; parse/ranking are bounded. Actual Worker
  CPU and D1 metering remain production verification items, not local PASS.
- Persistence compares semantic payload; changing retrieval time alone causes
  zero writes. A successful changed snapshot atomically replaces withdrawn rows.
  Empty/provider-failed scans preserve last-good data. Snapshot retention removes
  older date snapshots only, never actual history or forecast/outcome evidence.
- At the normal two daily scans, at most two snapshot upserts and one expired
  snapshot deletion per day; primary-key index amplification must be metered,
  but this is single-digit logical writes rather than per-flight UPSERTs.
- Traffic sensitivity adds at most one indexed row read per uncached summary:
  100 / 500 / 1k / 5k / 10k / 20k uncached reads add at most the same row counts.
  This is marginal cost only, not a total traffic-capacity claim. Cache unchanged.
- Existing 70/85/95 guardrails, zero paid runtime and source failure handling stay.
- Migration 0018 must run before the new collector; the existing production
  deployment applies migrations before Worker deployment. Roll back application
  code if needed; leave the harmless snapshot table, preserving actual history.

## Display

Personal briefing body 16→15px, headings 24–32→22–28px, main passenger lines
18→16px, card values 24→21px, notes 14→13px, button text 16→14px. Controls
retain a 44px touch height with less padding. Location and terminal share a row
where space allows; date buttons follow. User-selected font enlargement remains.

## Validation

Typecheck, lint and secret scan passed. SQLite regression exercises changed-only
writes, withdrawn-flight replacement, empty refresh preservation, bounded parser,
retention and truthful future briefing labels. A1 tests preserve current/history
counts while retaining tomorrow separately with no extra calls. Summary batching
tests retain one round trip with one additional statement. Migration tests cover
0018 alongside immutable forecast history protections.
