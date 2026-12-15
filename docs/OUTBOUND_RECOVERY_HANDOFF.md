# OUTBOUND + RECOVERY implementation handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

2026-12-14 · Codex · owner-authorized autonomous continuation; implementation evidence, not independent review.

Base: Milestone B acceptance candidate **8317e23ebb0a0b7d85adeed5b9214324c98f69df**, preserved on `codex/milestone-b-acceptance` and `codex/milestone-b-integration`. Separate worktree `/private/tmp/wms-outbound-recovery`, branch `codex/outbound-recovery`. Main, published candidates and GitHub PRs untouched; no push or paid/hosted resource. Independent validation remains required.

Authority: approved FR-004/008/009/011–013, BP-07–11/16–20, D-020–026/033–035, ARCHITECTURE §§2–4, frozen INV_CORE_CONTRACTS and both Milestone B slice handoffs. No inventory primitive or frozen policy change, no dependency added. D-036 records the design's unresolved abnormal-departure question; it is **Open**, not a new accepted policy.

## Delivered behavior

- Manager release of completely valid RESERVED orders creates discrete receipt-layer pick tasks and packing capacity claims. Workers/managers execute only assigned explicitly started tasks. Partial picks move original layers and S→F atomically. Wrong location/item/batch/quantity is rejected. Short pick reports freeze the source and hold the order without assuming loss; manager verifies no unrecorded movement and actual count before closing/recreating remaining work. Real loss uses the existing adjustment/reconciliation workflow.
- Released-order reallocation refuses started/uncertain dependencies, cancels obsolete OPEN work, plans complete replacements using the existing allocator, retains RELEASED lifecycle and regenerates required picks atomically. No replacement before invalid physical custody is recovered.
- Packing verifies the entire current custody by raw package/location/item/batch scans and actual counts. One package/order, immutable content snapshots by `pack_seq`. Physical stock remains in balances. F/condition-changing movements invalidate packed/staged snapshots through a new owning-slice trigger.
- Staging creates one capacity/source-claim task per balance, with partial confirmations and package/identity/destination scans. Only unstaged units are regenerated after verified no-movement reconciliation. Dispatch requires the complete current eligible snapshot, all custody at the recorded staging location, no other active work, no hold/cancellation and actual handover confirmation. Shared shipment guard deducts once with F→H; later ordinary cancellation is refused.
- Cancellation cancels OPEN work and releases safe S/D only. Started work becomes EXCEPTION and retains custody/claims until the **current assignee acknowledges stop** and a manager verifies no unrecorded movement plus scanned identity/count/location. No automatic physical reversal. Verified recovery tasks move actual stock, preserve receipt layers, validate destination/weight/capacity/condition/expiry, and pair F→R (cancel) or F→D (replacement). Repack return retains F and moves actual staging custody back to packing. Cancel finalizes only when S/D/F/H and active/uncertain work are zero; package becomes VOID.
- Adjustment count freezes block new/started recovery until unsupported work is stopped and the count reconciled. Complete actual departure during cancellation uses the same unique shipment/deduction guard and records unsuccessful cancellation. Incomplete/identity-uncertain departure records an OPEN physical exception, retains last verified custody, and blocks new or existing recovery pending owner policy (D-036).
- Manager Orders has refresh, release, assignment choices, task creation/progress, cancellation, recovery and reconciliation forms. Existing Tasks/Exceptions link to the owning order workflow; deep links fetch the selected order independently of the latest-200 list. Workers have movement scans, complete-content pack/dispatch forms, problem reports and cancellation stop acknowledgement. Pending keys/exact requests persist before sending; reload offers explicit same-request retry/status lookup, with conflicting actions disabled and no automatic physical repetition.

## API and storage

All endpoints under `/api/v1/warehouses/:warehouseId`, shared strict Zod request contracts, same-origin protection, warehouse-locked kernel and transactional operation/audit writes:

| Endpoint | Actor / behavior |
|---|---|
| POST `/orders/:id/release` | Manager; expected order version, packing destination, assignee |
| POST `/orders/:id/outbound-tasks` | Manager; PACK, per-balance STAGE or DISPATCH generation |
| POST `/orders/:id/reallocate` | Existing manager allocator extended with released-work prepare/regenerate hooks |
| POST `/orders/:id/cancel` | Manager; expected version and reason; safe release plus explicit started-work stop |
| POST `/orders/:id/recovery-tasks` | Manager directs balance/quantity/destination/verified condition/purpose |
| POST `/orders/:id/reconcile-task` | Manager; verified no movement, matching count and raw identity/location, after assignee acknowledgement during cancellation |
| POST `/orders/:id/actual-departure` | Manager; complete verified shipment or persisted unresolved observation |
| GET `/orders/:id/outbound` | Manager snapshot: package, custody, work and unresolved exceptions |
| POST `/tasks/:id/acknowledge-stop` | Current assignee; explicit no-unrecorded-movement acknowledgement |
| GET `/tasks/:id/package` | Task-relevant package/custody only; worker sees own assigned task |
| POST `/tasks/:id/confirm` | Existing single physical path, extended with PICK/PACK/STAGE/DISPATCH/RECOVERY handlers |

OUTBOUND migration **1797552000000**, RECOVERY **1797638400000**, in their frozen allocated ranges. New packages/append-only package_contents, warehouse-scoped order/location/lot references, task/exception order links, directed recovery metadata, per-type task constraints, deferred snapshot identity/operation guard, same-order task/commitment guard. Runtime gets SELECT/INSERT only on snapshots, SELECT/INSERT/UPDATE on packages, no DELETE/TRUNCATE; private functions revoke PUBLIC/provider API role execution. Owning migration rollback removes new objects before the existing slices. Down migrations destroy slice data: they are disposable-test rollback, not operational history recovery.

Changed groups: `modules/outbound/*`, `modules/recovery/*`; task/router/order extension points; contracts/tasks/outbound; manager Orders/outbound and worker task/exception interfaces; two migrations and registration; provisioning verifier; new oracle/contract/PostgreSQL/browser tests and documentation. Test fixture-only adaptation adds the real order reference to the existing `insertTask` helper when a commitment is supplied. Frozen inventory application modules, migration and catalog/inventory contracts remain byte-identical to the Milestone B candidate.

## Verification and remaining limits

Actual final results: **150 unit, 240 PostgreSQL integration (30 new operational scenarios), 15 browser E2E tests and 100 provisioning simulation checks pass**. Frozen install, clean seven-migration apply/no-op rerun, rollback/reapply, lint, typecheck, build and private-schema verifier pass. Commands/results are recorded in TEST_PLAN §8. Tests use real production inbound/order/task/adjustment commands; inventory, inbound, order and outbound oracles compose after scenarios. Coverage includes partial/short picking, expiry before execution and after packing, verified recovery/replacement/repack, loss during started recovery, snapshot/physical conservation, cancellation start/dispatch races in both forced lock orderings, authorization, append-only grants and rollback after ledger writes. Browser tests exercise phone-sized worker execution, lost dispatch response/reload/replay and cancellation stop/recovery.

Local resources only: container `wms-outbound-recovery-pg`, PostgreSQL 17.12, loopback **55490**, `outbound_recovery_test` / `outbound_recovery_e2e`, browser **33490**. Reproduction environment/logs `/private/tmp/wms-outbound-recovery-env.sh` and `/private/tmp/wms-or-*.log`, ignored/outside repository. Managed provisioning remains simulation; hosted TLS/provider/scanner/throughput validation is not claimed. Existing bounded selectors and 100 kB API body limit remain; package verification accepts at most 1000 balance rows within that body limit. Non-failing >500 kB bundle warning persists. PLAN-INTEL is untouched.

D-036 is the only unresolved business-policy case in this scope; the affected order remains blocked. Independent review and owner acceptance are pending; no self-approval or waiver.
