# INBOUND handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

Implemented on `claude/inbound`, baseline `669eac3b7b2cf8e3614eb5e88179dd2cf8d02d48`. Claude Code built the slice; Codex completed the existing implementation on 2026-12-14. The owner accepted this handoff for integration and independent validation and authorized the candidate commit, push and PR on 2026-12-14. Neither INBOUND nor RESERVE-ADJUST may be merged under this authorization. This is implementation evidence, not independent review.

Authority: approved REQUIREMENTS FR-002–004/012, BP-01/11–15/17–20, ARCHITECTURE §§2–4, D-021–026/033–035 and frozen [INV_CORE_CONTRACTS](INV_CORE_CONTRACTS.md). No new business policy, dependency or architecture decision.

## API and storage

All commands use the warehouse-locked kernel, actor-scoped Idempotency-Key, Origin protection and atomic ledger/audit/result writes. Manager reads use read-only repeatable-read snapshots. Workers read only their assigned tasks and execute only assigned started work; managers self-assign to execute.

| Endpoint under `/api/v1/warehouses/:warehouseId` | Behavior |
|---|---|
| POST/GET `/inbound-orders`, GET `/:id` | Manager expectation, distinct SKU lines, receipt tasks and dock capacity claims; expected/received/closed-short and independent QC/putaway progress |
| POST `/inbound-orders/:id/close` | Explicit close; reason for missing units; started receiving must report its remainder before close-short |
| POST `/inbound-orders/:id/unexpected-goods` | Manager or delivery worker: refused discrepancy only, known accepted RESTRICTED receipt, or quantity-bearing unidentified custody; never changes expected-line received counters |
| POST `/inbound/qc-tasks`, `/inbound/putaway-tasks` | Manager claims source stock and directed destination capacity; QC includes explicit hold re-inspection |
| GET `/inbound/putaway-destinations` | Manager compatibility/capacity/weight choices with refusal reasons |
| GET `/tasks`, `/:id`, `/tasks/assignees` | Own worker queue or manager views/assignment choices |
| POST `/tasks/:id/assign`, `/start`, `/confirm`, `/report-exception`, `/close-short`, `/cancel` | Generic lifecycle; receipt/QC/putaway physical confirmation handlers; only unstarted work can be cancelled/reassigned; receipt remainder closes through the expectation |
| GET `/exceptions`, `/:id`; POST `/:id/resolve`, `/identify`, `/remove-unidentified` | Manager discrepancy handling and accountable unknown-goods conversion/removal |
| POST `/inbound/balances/:id/remove` | Manager-authorized actual removal of rejected/restricted uncommitted goods; no automatic reversal |

Exact request/DTO schemas are `packages/contracts/src/{inbound,tasks}.ts`. Migration `1797379200000` owns inbound tables, scoped line references on lots/tasks, expectation references on exceptions and inbound task shape checks. It does not depend on RESERVE-ADJUST. Runtime has SELECT/INSERT/UPDATE on new tables, no DELETE/TRUNCATE. Rollback/reapply and grants are tested; rollback drops inbound data and is not an operational history-preservation procedure.

Manager routes: `/manager/inbound`, `/manager/tasks`, `/manager/exceptions`, `/manager/my-tasks`. Worker `/worker` supplies queue, explicit start, raw location/item/batch scans, partial confirmations and discrepancy reports. Worker task actions, including unexpected-goods reporting, share an actor/task-scoped localStorage record containing the exact pending request/key. Unresolved actions block conflicting submissions; reload offers explicit same-request retry or status lookup, with no automatic physical repetition.

## RESERVE-ADJUST compatibility

- Source and destination claims use the frozen task remaining/status semantics. Partial confirmation consumes only the confirmed claim; close-short or unstarted cancellation releases the remainder without moving stock.
- Re-read status, source freeze, active/unblocked source and available backing after the warehouse lock. Adjustment-cancelled OPEN work cannot start. Frozen started work cannot confirm, even a quantity that still fits recorded stock. QC/putaway creation also refuses frozen sources.
- Reporting a source discrepancy references the balance, freezing other normal work. Manager resume/close-short resolves only that task's discrepancies. A separate `ADJUSTMENT_RECONCILIATION` freeze remains owned by RESERVE-ADJUST.
- Verified no-movement remainder can be reported and closed short; recorded loss stays recorded, destination claims release, then the adjustment endpoint may reconcile its count and unfreeze. Recreate valid inbound work for the remaining stock afterward. No automatic loss or recovery is inferred from a task report.
- Keep migration registration in timestamp order and combine router/contract/layout/truncation registrations when integrating PR #4. No frozen inventory primitive or RESERVE-ADJUST file was changed. Compatibility regressions use shared-contract fixtures reproducing adjustment loss, cancellation and freezes; the two branches have not been merged or run as one application here.

## Validation and limits

Actual results and acceptance traceability: [TEST_PLAN §8](TEST_PLAN.md#8-validation-results-actual-runs-only). Isolated existing resources: Compose project `wms-inbound`, PostgreSQL 17.12 at local port 55441 (`wms_test`, `wms_e2e`), E2E server port 3141. No other database/worktree reset.

Candidate publication authorized; independent review and combined integration validation remain pending. No hosted deployment, scanner hardware, throughput or full cross-slice AT-01 claim. Task confirmation reload recovery is tested; manager forms using the existing `useCommand` retain retry keys in memory. Large selectors remain bounded by their existing list limits. The production build emits a non-failing >500 kB bundle warning. Outbound/recovery and adjustment-owned exception resolution remain with their owning slices.
