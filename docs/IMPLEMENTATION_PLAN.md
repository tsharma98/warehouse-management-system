# Implementation plan

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

Owner-approved architecture; current execution state is in PROGRESS.md. Critical path below; every slice includes API/UI where applicable, tests, PROGRESS and actual test results. Do not claim verified without execution. P1 only after P0 validated. Target Dec 15, deadline Dec 16, high risk; protect demo/validation time, report blockers early.

| ID / depends on | Scope / owner | Acceptance / exclusions |
|---|---|---|
| DOC-004 / baseline | Claude integrates approved docs only | diff preserves D-001–012 and FR/NFR/INV/AT priorities; append test/journal; no app changes |
| FOUNDATION-001 / DOC-004 | Claude: workspace, Express/React shell, private PG migrations, session auth, health, CI, hosted smoke | clean install/build/type/lint, real DB login/logout/CSRF/rate limit, role routes, SPA fallback, no secrets; no inventory business logic |
| FOUNDATION-002 / 001 | Claude: runCommand tx, idempotency, audit, clock, error mapping | AT-14/16; concurrent same key, changed command/target/body, rollback; historical replay/auth tests |
| INV-CORE / 002 | Claude: master data, immutable layers, balances/ledger, claims/commitment schema and constraints, inventory primitives | AT-04/24, invariant oracle; expiry/date, null-safe uniqueness, capacity/weight/compatibility; no workflow bypass |
| INBOUND / INV | Claude: expectation, assigned receipt, QC, putaway, discrepancies/unknown conversion, close/remove | AT-02/03/05/17/23; full inbound worker/manager UI, actual custody, concurrent source/destination claims |
| RESERVE-ADJUST / INV + inbound test fixtures | Codex (owner-assigned Milestone B): full atomic allocation, FEFO/FIFO, loss/deficits, reallocation, stale adjustments | AT-06/07/09/16, actual loss/claims freeze; no partial allocation or invented age |
| OUTBOUND / reserve | Codex (owner-authorized autonomous continuation): release, assigned start/pick/pack/stage/dispatch | AT-08/10/12/13/15/17, physical conservation and replay; no partial shipment |
| RECOVERY / outbound | Codex (same authorization): cancel, stop acknowledgement, exception resolution, expiry recovery/repack, actual complete departure reconciliation | AT-11/12/13, both race orders, no false reversal; escalate abnormal partial departure |
| PLAN-INTEL / stable inventory + order/demand/read contracts | Codex or separate Claude worktree: forecast/workforce/finance/intelligence and manager UI | AT-18/19/21/22, exact numeric, history coverage, no mutation; no ML/auto action |
| UI / stable per-slice DTOs | separate worktree if helpful, otherwise slice authors | manager setup/operations and worker scan/retry flows, mobile; no invented API |
| DEMO / all P0 | Claude integration; independent Codex review of Claude work, Claude reviews Codex work | AT-01–24, clean setup, hosted and local demo, seed through commands, actual test report |

## Parallel execution
Critical-path branch owns migrations, shared contracts, docs and schema. Freeze shared baseline after INV-CORE; planning may start only once its demand/order and inventory read contracts are frozen, not merely because inventory tables exist. UI parallelizes only against accepted per-slice contracts. Each agent gets one branch/worktree (`git worktree add ../wms-<task-id> -b <agent>/<task-id>` from agreed committed baseline). No overlapping file ownership; merge small reviewed changes, rerun relevant integration tests. Owner authorizes commits/pushes. Review agent must differ from implementation author. Codex reviews foundational and critical mutations first; if Codex implements planning, Claude reviews that track. Preserve original reviews, record actual findings and fixes. No independent review claimed for unexecuted tests.

## Task handoff standard
Each task reads AGENTS/CLAUDE, relevant accepted ARCHITECTURE/REQUIREMENTS/DECISIONS, current PROGRESS and TEST_PLAN; report actual HEAD, scope, changed files, decisions, commands/results, skipped tests, risks and next task. Stop on unapproved material policy. Foundation prompt is explicit first task; later task scope/acceptance above plus referenced contracts are binding. No P0 downgrade without owner approval.
