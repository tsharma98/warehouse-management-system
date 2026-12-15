# RESERVE-ADJUST handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

Implemented on `codex/reserve-adjust`, base `669eac3b7b2cf8e3614eb5e88179dd2cf8d02d48` (merged INV-CORE). Owner accepted this handoff for independent review and authorized candidate commit, push and PR on 2026-12-14. Independent review remains pending; merge is not authorized. Authority: REQUIREMENTS FR-006/010/013, ARCHITECTURE §§2–4, D-020/022–026/033–035 and frozen INV_CORE_CONTRACTS. The owner confirmed D-034/D-035, including the batch-only and equal-expiry unknown-age readings, in this milestone's implementation instruction. No new business policy or dependency.

## API and storage

Manager commands under `/api/v1/warehouses/:warehouseId` use the accepted command envelope, Origin protection and actor-scoped Idempotency-Key. All mutable preconditions run after the warehouse lock through `ctx.manager`. Reads are manager-only repeatable-read snapshots.

| Endpoint | Request / result |
|---|---|
| POST `/orders` | `{code,lines:[{skuId,quantity}]}` → order; warehouse-local creation demand date |
| PUT `/orders/:id/lines` | `{expectedVersion,lines}` → order; only unallocated OPEN orders; old lines retained inactive |
| POST `/orders/:id/reserve` | `{expectedVersion}` → complete allocation or committed OPEN/HELD result without new partial commitments |
| POST `/orders/:id/revalidate` | `{expectedVersion}` → expired S→D, computed invalid backing and hold |
| POST `/orders/:id/reallocate` | `{expectedVersion}` → complete replacement or HELD; old D→R, new S linked by replacesCommitmentId |
| GET `/orders`, `/orders/:id` | Order lines, bucket totals, invalid backing, holds and full commitment lineage; list is latest 200 |
| POST `/inventory/adjustments/gain` | SKU, actual location, positive quantity, reason, batch/expiry (nullable), verified receipt time (nullable), actual discovery time |
| POST `/inventory/adjustments/loss` | Balance, expectedVersion, positive quantity and reason |
| POST `/inventory/adjustments/reconcile` | Exception, balance, expectedVersion, observedQuantity and reason; closes only this slice's exception after physical/claim checks |
| GET `/inventory/adjustments` | Latest 200 movements with cost/reason; open adjustment exceptions with current source observation, including empty sources |

Exact schemas: `packages/contracts/src/{orders,adjustments}.ts`. Manager routes: `/manager/orders` and `/manager/adjustments`. Adjustment confirmations preserve exact request/key per actor and warehouse across reload and browser tabs after a lost response (shared `usePendingCommand`, since `c4f338b`; sessionStorage before); explicit retry never instructs repetition of physical work. The order editor retains its starting version; a fresh Edit reload is explicit.

Migration `1797465600000` creates orders/order_lines and the scoped commitment→order-line FK. Deferred constraints enforce same-SKU demand and `sum(S+F+D+H)=requested` for active RESERVED/RELEASED lines, no OPEN/inactive backing, and no excess demand. Frozen Q/F/ledger constraints remain in force. Runtime has SELECT/INSERT/UPDATE, no DELETE/TRUNCATE; new trigger has no PUBLIC/API-role execution grant. New objects revoke managed-provider API-role defaults. Rollback/reapply was tested on the disposable schema; down migration drops order data and must not be used to preserve operational history. Use backups and a forward migration after operational use.

## Reconciliation and consuming-slice obligations

- Reserve plans all lines against one per-SKU available-stock pool before creating any commitment. Frozen eligibility/FEFO/FIFO includes claims, blocked/restricted/expired inventory and unknown-age ordering.
- Loss is an actual external movement with configured cost snapshot (null means unknown). Free units absorb loss first; oldest reservations by creation time/stable ID retain backing. S→D or paired F→D preserves demand and physical conservation. Affected orders are held.
- Unsupported OPEN movement/pick tasks are cancelled and audited. Started/exception work remains unchanged with an `ADJUSTMENT_RECONCILIATION` source freeze; pending destination claims remain. INBOUND must revalidate task status/source/remaining after the warehouse lock and provide its own verified resolution for started work. This slice does not implement those task commands.
- A placement-violating real gain is still recorded in restricted custody, with a physical exception and blocked destination. Reconciliation refuses unsupported claims/picks, count differences and capacity/weight/compatibility violations. Resolving this exception does not make restricted goods accepted or automatically unblock a location.
- OUTBOUND must use these real order lines and the frozen commitment primitives; implement release/task generation, source eligibility checks, F/movement pairing, snapshot invalidation and warehouse authorization. Released-order reallocation is refused here until OUTBOUND can atomically regenerate affected pick work; this slice creates no RELEASED orders. Expired/restricted F must undergo verified recovery before replacement. Picking, packing, dispatch, cancellation and full outbound recovery remain subsequent slices.
- PLAN-INTEL must use demand_date, active lines, lifecycle and immutable commitment lineage without double-counting R as demand or F as new physical stock. Derived invalid backing is not a second deficit.
- Integration must add only necessary router/export/migration registrations from each branch; keep INBOUND's earlier migration block and this slice's block distinct. Existing inventory tests now create real order/line fixtures rather than dangling UUIDs (owner-approved fixture-only change).
- Compose `ORDER_INVARIANTS` from `apps/api/tests/helpers/orders-oracle.ts` with the frozen inventory oracle in later slice tests. It checks line conservation, scoped SKU references and replacement lineage.

## Validation and limits

Actual commands/results are in TEST_PLAN §8 under RESERVE-ADJUST. Tests use inventory fixtures, not an inbound implementation. Local databases: `reserve_adjust_test`, `reserve_adjust_e2e`, Docker project `codexreserveadjust`, PostgreSQL port 55479; targeted browser port 33209. Private environment and helper configuration are ignored, not committed. No other worktree/database/volume was reset.

Hosted validation and independent review remain separate. The manager lists/selectors currently bound their displayed result sets to 200; large operational datasets need pagination/search refinement. No hosted, scanner-hardware, throughput or full cross-slice acceptance claim.

FRV-03 backend refinement (2026-12-14): order lists now use explicit limit/offset metadata and lifecycle/recorded-hold/code filters. The original 200-row cap is no longer the backend contract. OrdersPage has the paging, filter and search controls since RELEASE-INTEGRATION. Exact contract and compatibility instructions: [remediation handoff](FINAL_REVIEW_REMEDIATION_HANDOFF.md). Other bounded selectors and FA-09 optimization are outside this remediation.
