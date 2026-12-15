# PLAN-INTEL implementation handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

2026-12-14 · Codex · branch `codex/plan-intel`, base `1c6b421`. Implementation validation, **not independent acceptance**. No push, merge, preserved-candidate change or hosted resource.

## Delivered scope

Approved FR-019–022, BP-21–32, D-027/028 and ARCHITECTURE §5; existing FR-023/024 behavior retained. Manager navigation → **Intelligence & planning** opens the Warehouse Intelligence Centre.

- Demand uses active lines of historical orders by warehouse-local creation date, including unshipped demand. Only terminal CANCELLED orders are removed from historical demand; cancellation requests are not treated as completed cancellations. Fulfilment workload excludes CANCELLING orders. Completed-day windows, contiguous declared coverage, covered-day denominator, known zeros, low confidence and unavailable history are explicit. Configurable lookback, common planning horizon and seasonal/promotional uplift. Synthetic evidence is selected separately, never blended with real orders.
- Forecast is additional future demand. Shortage adds current unbacked backlog to the forecast and subtracts derived available stock once; speculative receipts are excluded. Invalid S and F backing count as unbacked without changing commitments or custody. Valid picked F reduces remaining picking workload; packed/staged valid orders avoid duplicate packing workload.
- Workforce uses due/overdue expected receiving remainder, accepted receiving/QC stock awaiting placement plus expected inbound once for putaway, outstanding unpicked demand plus forecast for picking, distinct unpacked/repack orders plus distinct-order forecast for packing. Historical units/order is calculated across SKUs. Pooled staffing divides exact total worker-hours by productive hours/day × planning days, then ceilings. Rates, worker count, hourly cost and coverage can remain unknown; partial known-workload hours and unavailable totals are labelled.
- Current physical/available/damaged/near-expiry estimates use configured current SKU costs. Loss values use existing immutable ADJUSTMENT_LOSS cost snapshots, with movement/operation/time evidence. Unknown SKU cost quantities and unidentified custody are separate. Subsets overlap and are not additive losses. Costs/rates persist as PostgreSQL numeric(18,4); calculations use bigint rationals, ceilings before formatting, HALF UP formatting (money two decimals, subtotal/hours four). No FX or accounting valuation.
- Read-only recommendations implement shortage, near-expiry exposure with explicitly eligible FEFO quantities, expired stock, staffing gap, effective unit/weight utilization (85%, full, overfull), commitment deficits and open discrepancies. Each has severity, entity, evidence and an authorized workflow link. All GET aliases compute one consistent snapshot and cannot mutate stock, order/task state, operations or audit history.
- Manager inputs use stale-version protection and persist the exact pending settings request/key across reload. Explicit retry replays it once; conflicting saves are disabled. Loading, errors, empty SKU/location data and missing calculation inputs are visible. Forecast stock/demand bars supplement tables; existing design components are reused.

## Storage, API and files

Migration **1797724800000-PlanIntel** adds warehouse planning settings/coverage/version and `synthetic_demand`. Synthetic imports append immutable batches referencing their operation, with scoped SKU FKs; the warehouse selects the current batch. Replacement does not delete prior evidence. Runtime history grants are SELECT/INSERT only and the existing append-only trigger is used. No dependency, inventory primitive, catalog contract or operational workflow change.

Under `/api/v1/warehouses/:warehouseId`:

| Endpoint | Contract |
|---|---|
| GET `/planning/settings` | Manager settings and version |
| POST `/planning/settings` | Manager, full validated settings plus `expectedVersion`, Idempotency-Key; kernel transaction and audit |
| POST `/planning/synthetic-history` | Manager, Idempotency-Key; `{coverageStart, coverageEnd, rows:[{date, skuId, orderKey, units}]}`; completed contiguous coverage attestation, maximum 1,000 rows and existing 100 kB request bound; SKU scoped; atomic immutable batch |
| GET `/planning/report` | Combined forecast/workforce/financials/utilization/recommendations; one READ ONLY REPEATABLE READ transaction |
| GET `/planning/forecast`, `/planning/workforce`, `/intelligence/financials`, `/intelligence/recommendations` | Same combined report schema, preserving mutually consistent evidence |

GET query: `historySource=REAL` (default) or `SYNTHETIC`; optional `lookbackDays`, `horizonDays`, `upliftPct` for nonpersistent scenarios. Integer aggregates and decimals are strings. Rates are units/hour except packing orders/hour. Synthetic `orderKey` groups SKU rows on the same demand date; real evidence uses distinct order IDs. Import coverage includes known-zero days, not invented observations. History imports are available through the manager API; the UI selects the evidence source and edits real-history coverage/settings.

Changed modules: `apps/api/src/modules/planning/*`, new migration/registration/router mount; `packages/contracts/src/planning.ts`/export; `apps/web/src/features/planning/PlanningPage.tsx` and ManagerShell; provisioning verifier and migration/reset test expectations; contract, exact-arithmetic, production PostgreSQL and browser tests. Documentation: architecture, progress, test plan, AI journal and this handoff. Existing inventory/claim/load query helpers are consumed unchanged.

## Verification and limits

Actual commands/results are recorded in [TEST_PLAN §8](TEST_PLAN.md#8-validation-results-actual-runs-only). Final candidate validation passed **157 unit, 262 PostgreSQL integration, 19 browser tests and 100 provisioning simulation checks**, frozen install, clean eight-migration apply/no-op rerun, lint/typecheck/build, private-schema verifier and frozen-path/diff checks. The local commit containing this handoff is the candidate; independent acceptance remains pending.

New acceptance cases cover AT-18/19/21/22: 70/7×7×1.2=84; available50/backlog20 gives shortage54; missing/partial/zero coverage; real local-date demand without dispatch bias; distinct orders and multi-day labor; 3×1.2345=3.7035→3.70; unknown/later-edited costs and replayed immutable loss; no read-side mutation; authorization/isolation; settings idempotency, stale versions, rollback and revocation behind a warehouse lock; concurrent-commit snapshot consistency. AT-23 consumes existing physical/pending unit/weight semantics, including 85% pending utilization and conversion without double counting. Existing AT-24 spatial roundtrip and capacity guard regressions remain in the full suites.

Isolation: PostgreSQL 17.12 container `wms-plan-intel-pg`, loopback port **55491**, databases `plan_intel_test`, `plan_intel_e2e`, `plan_intel_migrations_test`; browser **33491**. Node24.24.0 / pnpm10.34.10. Ignored `.env` and `.local` hold only local reproduction settings, logs and a desktop screenshot; not deliverable credentials. Other worktree resources were not reset. The test container is stopped after validation; `docker start wms-plan-intel-pg` restores the retained isolated resources for review.

No new business policy or architecture decision. Persistence shape, rational arithmetic and formatting implement the approved design; conventions are recorded in ARCHITECTURE §7. D-036 remains Open and its existing abnormal-departure block is unchanged. Independent review/owner acceptance, hosted TLS/provider validation, representative throughput and hardware validation remain outstanding. The existing >500 kB bundle warning is non-failing. Complete reports include warehouse-wide evidence; no large-warehouse performance claim. Productivity and coverage remain manager attestations, not benchmarks or inferred completeness; no invented order size when distinct-order history is absent.
