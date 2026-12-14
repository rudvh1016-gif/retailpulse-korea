# Owner-approved zero-cost D1 direction — implementation handoff (2026-12-13 KST)

Status: policy/design only; no production mutation, migration, deployment or new schedule performed by this PR. Mandatory: AGENTS.md, CLAUDE.md, SHARED_PROJECT_STATE, ENGINEERING_DIRECTION, ZERO_COST_HYBRID_AUDIT, STORAGE_RETENTION. Fetch actual latest origin/main first.

## Evidence
- PR #643: verified compressed history for flights/passengers/weather; only weather originals eligible for cleanup. Public readers remain on existing bindings. PR #644: visual tests, not storage changes.
- PR #646 deployment job 150965267008, run 49077655913: 15:44 KST primary 491,528,192 / 500,000,000 bytes; overflow 27,586,560 bytes. Not a current live measurement.
- Run 49001350396: 10 account databases, 518,934,528 bytes used, 1,499,635,456 verified history reserve. Five roles verified; ownership and bindings of other five unknown. Run 49001184053: table estimates only, not physical reclaim guarantees.

## Logical role plan (not physical assignment)
| Role | Intended data | Existing binding status |
|---|---|---|
| Core | current airport, home, briefing, latest weather | primary |
| Congestion | T1/T2 wait observations | overflow |
| Flights | historical date/flight search | history-flights |
| Passenger forecast | historical hourly and comparisons | history-passengers |
| Environment / reusable reserve | latest weather or reassigned capacity | history-weather, preserve existing receipts until verified |
| Country/routes | composition and route data | unassigned |
| Official statistics | monthly/yearly data | unassigned |
| Forecast audit | immutable inputs, versions, outcomes | unassigned |
| Operations | collector and incident evidence | unassigned |
| Reserve | future safe cutover | unassigned |

Do not force equal utilization or assume all ten DBs belong to KORETAIL. Verify account inventory, ownership, schemas, bindings, dependencies, other projects and actual limits read-only; redact IDs/secrets. Keep at least 1 GB aggregate target reserve where feasible, existing 70/85/95% alarms and 420 MB archive stop. No paid plan, paid API, new paid resources or billing changes.

## Implementation order and acceptance
1. Verify existing scheduled retired-Seoul cleanup and runtime gate; retain its allowlist, recovery checks, shared lock and 40k daily write cap. No extra schedule or manual destructive run. Report recent actual results and defer reasons.
2. Trace all weather readers/writers, forecast inputs, recovery and stale fallback. Implement latest useful today/tomorrow forecast plus last-known-good, changed-only writes, no unlimited historical snapshots. Preserve forecast inputs and evidence. Test upstream failure, date rollover, changed/unchanged forecasts, locale and terminal parity. Plan bounded cleanup of obsolete historical weather only after dependencies, recovery and daily quota verified; do not purge archive receipts or immutable inputs blindly.
3. Implement read-only inventory and dry-run mapping; if other DBs are occupied, leave them untouched and use only verified KORETAIL capacity. No new DB at 10 slots. Use existing history codecs and limits; verify worker runtime compatibility and read budget. Do not route live traffic until parity tests pass.
4. For flights retain at least 56 days hot, passenger forecasts 90 days hot initially; preserve every supported historical date via verified archive reads, including range queries crossing boundary, search, comparisons, corrections and missing archive fallback. Test actual reader contract before deleting any primary originals. Keep predictions/outcomes immutable. Preserve official monthly data, composition, T1/T2 and seller briefing.
5. Separate role changes into reviewable PRs. Test local/staging, run applicable lint/typecheck/unit/build/render/E2E/secret checks and zero-cost audit. Verify account daily read/write usage (5M/100k shared UTC day), existing 3M/39,500 archive gates, Seoul/live reserves, lock, recovery bookmark, hash/row parity, actual file size and rollback. Unknown or ambiguous mutation response means stop, never blindly retry. No destructive cutover or production deployment without verified scope and release gates.
6. Report official before/after bytes, usage, date coverage, actual tests, CI, remaining blockers and exact SHA. First headroom goal 50 MB, next 150 MB; estimates only. Never promise a year of free operation or all 5 GB usable by this project without inventory proof.

No new paid resources, no Android or UI redesign, no changes to other projects. Resume from GitHub rather than requiring owner to copy this document.
