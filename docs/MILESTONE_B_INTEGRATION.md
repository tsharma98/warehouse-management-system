# Milestone B integration handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

2026-12-14 · Codex · implementation integration/validation, **not independent review**.

## Integrated tree

Existing isolated `codex/milestone-b-integration` worktree, baseline `669eac3b7b2cf8e3614eb5e88179dd2cf8d02d48`:

1. INBOUND `b19e52568c0380d054a7ba73335cd18e01153bfa` (PR #5) → local merge `1595de3`.
2. RESERVE-ADJUST `4cd8c85f5ebd8fb6aa5ac1fc9c20c85e8ca536da` (PR #4) → local merge `318ccb6`.

Both histories preserved. Main, original candidate branches and GitHub PRs untouched. Owner authorized the final local integration commit and separate OUTBOUND + RECOVERY continuation on 2026-12-14. This committed tree is the Milestone B acceptance candidate; branch not pushed.

Authority: approved requirements FR-002–004/006/010/012–013, frozen INV_CORE_CONTRACTS and [INBOUND](INBOUND_CONTRACTS.md)/[RESERVE-ADJUST](RESERVE_ADJUST_CONTRACTS.md) handoffs. No business-policy, architecture or dependency decision added; no DECISIONS entry required.

## Integration resolutions and files

Seven content conflicts resolved in the second merge:

- `apps/api/migrations/index.ts`: both migrations, INBOUND before RESERVE-ADJUST.
- `apps/api/src/app.ts`: both router sets and real inbound confirmation handlers.
- `packages/contracts/src/index.ts`: exports for inbound/tasks/orders/adjustments. Existing inbound error code retained; no conflicting error definition.
- `apps/api/tests/integration/migrations.int.test.ts`: both schema/grant expectations; INBOUND's target-based rollback helper removes later RESERVE-ADJUST before reverting INBOUND/core and reapplies in order.
- `docs/PROGRESS.md`, `docs/TEST_PLAN.md`, `docs/AI_JOURNAL.md`: preserve both slices' evidence; distinct journal IDs. Final docs update supersedes stale current-state/next-action text.

Automatic merges checked: `tests/helpers/database.ts` truncates both slices' tables together; real order/line fixtures from RESERVE-ADJUST satisfy the new FK; ManagerShell exposes both manager flows; WorkerShell retains INBOUND task routes. Default E2E config discovers all 13 tests and honors isolated `E2E_PORT` without another config change. No application fix beyond registrations was needed.

Final integration commit changes: new `apps/api/tests/integration/milestone-b.int.test.ts`, this handoff and updates to PROGRESS/TEST_PLAN/AI_JOURNAL. Complete inherited changes can be inspected with `git diff --stat 669eac3`; frozen INV-CORE application/migration/contracts paths compare unchanged.

## Cross-slice evidence

Seven passing real-PostgreSQL scenarios call production HTTP handlers, with only read observations and lock barriers in SQL:

| Scenarios | Observed behavior |
|---|---|
| Receipt → QC → putaway → allocate (1) | Receiving stock cannot reserve; real putaway makes its original receipt layer allocatable. Ten received, eight reserved, loss of three leaves seven physical and S=7/D=1, preserving eight units of demand |
| Unsupported OPEN QC and PUTAWAY (2) | Real adjustment loss 10→6 cancels work, audits invalidation and prevents start; putaway destination claims release |
| Started QC and PUTAWAY (2) | Real loss retains ten-unit claims and creates adjustment freeze; even a one-unit confirmation is refused without an operation. Early reconcile and worker reconcile are refused. Verified task discrepancy/manager close-short releases claims without another movement; adjustment freeze stays OPEN until its own count-verified reconcile. Replacement work confirms six remaining units |
| Loss-first and confirm-first races (2) | Both commands queued behind a real warehouse lock. Loss-first commits six stock and blocks confirmation on freeze. Confirm-first moves one unit and rejects stale adjustment observation, leaving nine at source. No double application or invalid stock |

Every scenario composes the frozen inventory oracle with INBOUND_INVARIANTS and ORDER_INVARIANTS; intermediate checkpoints verify conservation through freezes, claim release and resolution. Adjustment replay uses the same key/payload and produces no duplicate movement. Existing combined suites retain full authorization/idempotency/concurrency coverage.

Actual suite results/commands: [TEST_PLAN §8](TEST_PLAN.md#8-validation-results-actual-runs-only): **145 unit, 210 integration, 13 browser**, final focused **7/7**; install, clean migrations/rerun, lint, typecheck, build and provisioning verifier pass. Isolated PostgreSQL 17.12 container `wms-milestone-b-pg` uses port 55489, databases `milestone_b_test`/`milestone_b_e2e`; browser port 33489. The container was stopped after validation, preserving its disposable data; restart with `docker start wms-milestone-b-pg` for review. Private reproduction environment/logs are under `/private/tmp/wms-milestone-b-*` and `/private/tmp/wms-mb-*`, not committed.

## Readiness and limits

No material integration blocker or frozen-contract deviation found. Ready for independent review of the combined tree; Milestone C acceptance remains with the owner after that review; separate implementation continuation was authorized while the owner is unavailable. OUTBOUND, RECOVERY and PLAN-INTEL have not started. No self-approval, hosted/scanner/throughput claim or full outbound end-to-end conservation claim. Existing slice limitations remain: bounded selectors, manager form keys generally in memory, hosted D-032 validation pending. Build's >500 kB bundle warning is non-failing. Candidate CI was not rechecked (#4 passed, #5 pending per owner at task start).
