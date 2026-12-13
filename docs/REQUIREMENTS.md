# Requirements

> Status: Approved product baseline, 2026-12-13. Implementation and verification pending. Owner-approved P0 is binding; P1 conditional on validated P0; P2 excluded from assessment. Baseline ffacf68 (owner-verified).

## Conventions

- FR-### functional; NFR-### non-functional; EC-### edge case; INV-## system invariant. Candidate IDs remain source aliases. Domain identifiers must be checked against DOMAIN.md; do not rename them.
- Draft → Approved → Implemented → Verified (or Dropped). Approved P2 scope exclusions are not implementation obligations.
- All acceptance tests are planned, not executed. Test IDs resolve in section 4 (AT-##) and [TEST_PLAN.md](TEST_PLAN.md) (P1-T##, conditional).

## 1. Functional requirements
| ID | Requirement and acceptance criteria | Priority | Status | Source | Tests |
|---|---|---|---|---|---|
| FR-001 | Configure warehouse, zones, receiving/QC/storage/packing/staging locations, SKUs, unique identifiers, active/blocked status, storage requirements/capabilities and homogeneous SKU storage unit capacity. Reject incompatible destinations and invalid quantities. | P0 | Approved | C-F01; D-003 | AT-01, AT-04, AT-05, AT-20, AT-23, AT-24 |
| FR-002 | Manager creates inbound expectation; worker confirms partial receipts against expected SKU/quantity. Distinguish expected, received and disputed quantities; report excess/unexpected stock, reject normal receipt confirmation for it; manager may close short explicitly. Retry does not duplicate receipt. | P0 | Approved | C-F02; D-004 | AT-01, AT-02, AT-03, AT-14 |
| FR-003 | QC pass/hold/reject by quantity. Restricted goods remain accountable; rejected goods leave custody only on authorized actual removal. | P0 | Approved | C-F03; D-004 | AT-01, AT-03 |
| FR-004 | Directed putaway and controlled recovery moves. Reserve destination capacity on task creation, validate source/destination/identity/quantity on confirmation, conserve custody, prevent duplicate or concurrent over-allocation. | P0 | Approved | C-F04; D-004 | AT-01, AT-04, AT-05, AT-16, AT-17, AT-23 |
| FR-005 | View physical on-hand, eligible stock, reserved stock, available stock, fulfilment custody, restricted stock and deficits by applicable identity/location/status. Explain changes through audit. | P0 | Approved | C-F05; D-005 | AT-01, AT-09, AT-21 |
| FR-006 | Reserve entire order atomically from existing eligible storage at location/SKU/batch granularity or hold without new partial allocation. Deterministic FEFO/FIFO; concurrent demand cannot overcommit. | P0 | Approved | C-F06; D-005 | AT-06, AT-07, AT-08, AT-09 |
| FR-007 | Dedicated replenishment and dependencies; P0 directly picks eligible storage. Pending capacity protection stays P0. | P1 | Approved | C-F07; D-006 | P1-T01 |
| FR-008 | Explicit release after reservation, assigned discrete picking, actual quantity and identifier validation, partial pick, discrepancy reporting, reallocation or hold. | P0 | Approved | C-F08; D-006 | AT-01, AT-08, AT-10, AT-15, AT-17 |
| FR-009 | Verify complete contents, one identifiable logical package and shipment per order, explicit staging location, confirmed actual handover. No incomplete/cancelled dispatch; deduct once. | P0 | Approved | C-F09; D-006 | AT-01, AT-12, AT-13, AT-17 |
| FR-010 | P0 authorized adjustments with reason and concurrency protection, discrepancy and commitment revalidation. | P0 | Approved | C-F10; D-007 | AT-09, AT-15, AT-16 |
| FR-011 | Cancel before execution or recover picked/packed/staged goods via verified physical return before making stock eligible. Block dispatch during cancellation; no post-dispatch cancellation. | P0 | Approved | C-F11; D-007 | AT-11, AT-12 |
| FR-012 | Manager setup, orders, inventory/audit, dashboard, assignments, exceptions and planning; worker assigned task queue, scan/manual input, confirmations and exception reporting. Backend authorization. | P0 | Approved | C-F12; D-008 | AT-15, AT-17, AT-20 |
| FR-013 | P0 SKU optional batch/expiry tracking, FEFO for expiry-tracked goods and FIFO otherwise; exclude expired stock at allocation, pick and dispatch using warehouse local date (expiry <= today is ineligible). | P0 | Approved | C-F13; D-005 | AT-07, AT-08 |
| FR-014 | Full serial lifecycle and handling-unit splitting. | P2 | Approved | C-F14; D-003 | out of scope |
| FR-015 | Automated replenishment and advanced operational prioritization/metrics. | P1 | Approved | C-F15; D-006 | P1-T02 |
| FR-016 | Partial shipment and remaining-demand reconciliation; P0 hold incomplete orders. | P1 | Approved | C-F16; D-006 | P1-T03 |
| FR-017 | Long-term space, projected occupancy and dock planning; immediate pending incoming capacity remains P0. | P2 | Approved | C-F17; D-004 | out of scope |
| FR-018 | Advanced picking/slotting, real physical automation, multi-warehouse/owner and external integrations. | P2 | Approved | C-F18; D-003 | out of scope |
| FR-019 | SKU moving-average demand forecast from non-cancelled historical order demand (not dispatch only), default seven-day lookback, configurable horizon and promotional uplift, available-stock comparison and projected shortage; synthetic demo history labelled. | P0 | Approved | C-F19; D-009 | AT-18 |
| FR-020 | Estimate receiving, putaway, picking and packing labour using workload / configurable productivity per operation, sum worker-hours and ceil(hours/productive shift hours); compare available workers, show gap, manual assignment. Avoid duplicate known/forecast demand. | P0 | Approved | C-F20; D-009 | AT-19 |
| FR-021 | Financial estimates: configured SKU unit cost and hourly labour cost; on-hand/available/damaged/near-expiry value, inventory loss value and estimated labour cost. Show currency and assumptions; not accounting or audited valuation. | P0 | Approved | C-F21; D-010 | AT-21 |
| FR-022 | Unified Warehouse Intelligence Centre: projected shortages, expiry exposure, workforce gaps, storage utilization including pending capacity, and actionable rule-based recommendations linked to underlying data. No autonomous mutation; manager uses authorized existing workflows. | P0 | Approved | C-F22; D-010 | AT-22 |
| FR-023 | Optional SKU unit weight and location maximum supported weight; enforce actual plus pending incoming weight alongside unit capacity at reservation and confirmation. Configured limits are illustrative, not certified engineering/safety limits. | P0 | Approved | C-F23; D-011 | AT-23 |
| FR-024 | Spatial location metadata sufficient for future viewer (e.g. coordinates); configuration and retrieval, no 3D renderer required for P0. | P0 | Approved | C-F24; D-011 | AT-24 |
| FR-025 | Interactive 3D rack/aisle/location viewer with real inventory, occupancy, restricted status and location drill-down; no physics or layout designer. | P1 (high priority) | Approved | C-F25; D-012 | AT-25 |
| FR-026 | Explicitly simulated automated task executor using the same validation, authorization, state and inventory contracts; no physical equipment integration. | P1 | Approved | C-F26; D-012 | AT-26 |
| FR-027 | Natural-language warehouse assistant grounded in authorized operational data, no bypass of deterministic constraints or independent mutation. | P1 | Approved | C-F27; D-012 | AT-27 |
| FR-028 | Dedicated cycle counting/stocktakes; verify count reconciliation without blind overwrite. | P1 | Approved | C-F10; D-007 | P1-T04 |
| FR-029 | Configurable minimum shelf life and advanced allocation policies; verify configured eligibility. | P1 | Approved | C-F13; D-005 | P1-T05 |

DOC-01 — parallel targeted benchmarking of Fynd, SAP EWM, Oracle WMS, Manhattan Active WM, Infor WMS and Dynamics 365; investigate Gartner Magic Quadrant and Critical Capabilities where accessible. Cite official sources and distinguish observed features from inference; no unsupported rankings or alignment claims. Do not gate implementation on this research.
## 2. Non-functional requirements
| ID | Requirement and acceptance criteria | Priority | Status | Source | Tests |
|---|---|---|---|---|---|
| NFR-001 | Atomic mutations and state transitions; failed request leaves no partial effects. | P0 | Approved | C-N01; Milestone 03 | AT-16 |
| NFR-002 | Concurrent stock and capacity requests cannot overcommit new resources. | P0 | Approved | C-N02; Milestone 03 | AT-05, AT-06, AT-23 |
| NFR-003 | Stable logical operation identity; transactional idempotency, identical retry safe, incompatible replay rejected. | P0 | Approved | C-N03; Milestone 03 | AT-02, AT-13, AT-14 |
| NFR-004 | Server-side role/warehouse/assignment authorization; attributable audit actor, time, reason/operation and reference. | P0 | Approved | C-N04; Milestone 03 | AT-15 |
| NFR-005 | Uncertain physical work remains accountable; no automatic physical reversal; revalidate commitments after loss. | P0 | Approved | C-N05; Milestone 03 | AT-09, AT-11 |
| NFR-006 | Reproducible setup, seeded demo, usable manager/worker flows, clear errors, documented limitations and actual validation results. | P0 | Approved | C-N06; Milestone 03 | AT-20 |
| NFR-007 | Formal performance targets and representative benchmarks. | P1 | Approved | C-N07; Milestone 03 | P1-T06 |
| NFR-008 | Enhanced resilience, monitoring and accessibility; full offline sync outside P0. | P1 | Approved | C-N08; Milestone 03 | P1-T07 |

## 3. Business rules and invariants
- INV-01 Physical recorded balances nonnegative per supported identity.
- INV-02 Internal movements conserve quantity; include in-transit/fulfilment custody.
- INV-03 New commitments cannot exceed eligible uncommitted stock.
- INV-04 Genuine authorized loss may create explicit reservation deficit, not fictitious stock or silent cancellation.
- INV-05 Commitments counted once across storage and fulfilment custody.
- INV-06 Restricted/expired inventory ineligible for normal allocation; expiry rechecked at execution.
- INV-07 Ordinary planned storage operations enforce occupancy + valid pending incoming <= capacity; revalidate at confirmation.
- INV-08 Preserve SKU and applicable batch/expiry identity through movement and shipment.
- INV-09 Putaway, pick, pack, stage and recovery do not reduce total physical stock.
- INV-10 Confirmed dispatch deducts exactly once.
- INV-11 Cancellation does not reverse physical movement automatically.
- INV-12 Replay cannot repeat inventory effects.
- INV-13 Failed operations leave no partial inventory/task mutations.
- INV-14 Every inventory mutation auditable by actor, timestamp, operation/reason and reference.

- INV-15 Planned storage placement must respect configured weight limits including valid pending incoming weight; revalidate at confirmation. Missing weight data must not silently bypass an applicable limit (recommended fail-closed policy for architecture/owner confirmation).
- INV-16 Intelligence and financial projections are derived views; they cannot independently mutate physical inventory, commitments or task state, or bypass authorization.

Conservation: closing = opening + confirmed receipts - confirmed dispatch + signed adjustments - other authorized physical removals (do not double-count removals as adjustments). Available stock is nonnegative; deficits explicitly represented. Accepted but not put-away stock is not eligible. Homogeneous SKU storage can contain multiple batches of same SKU; pending incoming reservations must also respect compatibility. Short picks do not automatically prove physical loss; manager reconciles. On cancellation release unpicked commitments only, invalidate pending work, retain recovered custody until verified eligible return. Network retry is logical confirmation, never instruction to repeat physical work.

Domain traceability: retain candidate-to-DR mappings in MILESTONE_02_HANDOFF.md; validate actual identifiers against DOMAIN.md during integration.
## 4. Edge cases and acceptance criteria
Each AT-## below is also the acceptance reference for the corresponding scenario EC-### (e.g. AT-09 = EC-009). All planned; P1 scenarios conditional.
| ID | Test and expected result |
|---|---|
| AT-01 | End-to-end demo below: exact stock, custody, states and audit. |
| AT-02 | Duplicate receipt: add once. |
| AT-03 | Partial receipt and QC rejection: expected/received/restricted quantities correct; removal only when confirmed. |
| AT-04 | Blocked/incompatible destination: no mutation. |
| AT-05 | Concurrent putaway requests exceed capacity: only valid reservations succeed. |
| AT-06 | Concurrent orders exceed stock: no new overcommitment; failed full-order allocation leaves no partial reservation. |
| AT-07 | Multiple eligible expiry batches: FEFO; FIFO for untracked expiry. |
| AT-08 | Expiry after reservation: block execution, revalidate commitments. |
| AT-09 | Stock 100, committed 80, authorized loss 30: on-hand 70, available 0, deficit 10. |
| AT-10 | Short pick without alternative: incomplete order held. |
| AT-11 | Cancel partially picked or staged order: no dispatch, verified recovery required. |
| AT-12 | Incomplete/cancelled dispatch: rejected. |
| AT-13 | Duplicate dispatch/lost response: deduct once. |
| AT-14 | Same operation identity different payload: reject. |
| AT-15 | Unauthorized adjustment or unassigned restricted task: reject backend. |
| AT-16 | Failure midway: rollback. |
| AT-17 | Wrong SKU/batch/location identifier: reject without mutation. |
| AT-18 | Known historical demand and promotional uplift: deterministic forecast, no dispatch-only bias. |
| AT-19 | Known workload/rates/hours: correct labour and gap; no double counting. |
| AT-20 | Clean setup and seeded demo: reproducible, manager desktop and worker mobile usable. |
| AT-21 | Known unit cost, physical/available/damaged/near-expiry quantities and labour inputs produce correct labelled cost estimates; loss retries do not duplicate financial exposure. |
| AT-22 | Seeded shortage, expiry risk, labour gap and near-full location produce explainable recommendations based on current data; viewing recommendations does not mutate stock or tasks. |
| AT-23 | Weight limit 100 kg, current 60 kg, pending 30 kg: reject new 20 kg placement despite sufficient unit capacity; concurrent requests cannot exceed weight limit; confirm and cancel update pending claims correctly. |
| AT-24 | Configure and retrieve spatial metadata for locations; metadata does not alter inventory or capacity rules. |

Optional P1 acceptance (not submission gates): AT-25 viewer reflects actual location inventory and restrictions; AT-26 simulated executor cannot bypass task constraints and retry is safe; AT-27 assistant answers from authorized data, labels uncertainty and cannot mutate inventory independently.
DOC-01 acceptance: concise source-cited comparison with access limitations and no unsupported claims.

Additional architecture-derived adversarial checks should cover incoming capacity release, concurrent mixed-SKU placement, stale adjustment, cancellation/confirmation races and physical uncertainty. These refine approved guarantees rather than add features. No tests executed.
## 5. Demonstration scenario
Configure milk (chilled, batch/expiry), rice (ambient, batch/expiry), detergent (ambient, chemical-compatible). Configure locations and workers. Expect 100 milk, receive 90 (10 outstanding), QC accept 80 and hold 10. Reject ambient putaway; place 80 across two eligible expiry batches in chilled storage. Forecast promotional demand and labour. Reserve 30 milk FEFO, release, assign, pick by scan, pack, stage, hand over. Physical stock 90 until dispatch, then 60 (50 available + 10 held). Replay dispatch, still 60. Show audit. Add configured cost and weight data; demonstrate rejected overweight putaway, estimated stock/loss/labour values, actionable intelligence and location spatial metadata. Optional P1 viewer/executor/assistant only if actually implemented and validated. Demonstrate shortage, cancellation, capacity contention and deficit in independent scenarios/tests.
## 6. Out of scope
P1 candidate extensions: dedicated replenishment, cycle count/stocktake, partial/split shipments, multiple packages, post-dispatch returns, advanced shelf-life rules, mixed-SKU storage, blind receiving/over-receipt resolution, supplier returns, camera scanning/hardware validation, worker analytics, benchmarks and enhanced monitoring/accessibility. P2/outside assessment: multi-warehouse/owner, interwarehouse transfers, serials, UOM conversion/fractional inventory, volume modelling and structural/rack engineering (simple configured weight limits are P0), dock/yard/long-term space planning, cross-dock, nested handling units, recall automation, formal accounting/costing methods (operational cost estimates P0), future-stock reservations, wave/batch/cluster/zone picking, route/slotting/cartonization optimization, ERP/OMS/ASN/EDI/carrier integrations, delivery tracking, real robotics/conveyors/ASRS/RFID/WCS integrations (simulated execution P1), GS1 parsing, full offline sync, ML/automatic seasonality, automatic scheduling/skills/payroll, enterprise SSO/HA/DR/scaling/certification. 3D viewer, simulated executor and natural-language assistant are P1 as specified above. Specialized temperature monitoring, hazardous segregation and safety/regulatory certification are not implemented; capability tags are illustrative software constraints only. Newly enumerated exclusions are scope boundaries, not owner commitments to future implementation.
## 7. Unresolved policies and architecture boundary
Use approved contracts above and repository agent instructions. Do not restart product discovery. Inspect current repo and report commit. Timebox 45 minutes. Prefer simplest maintainable architecture that satisfies guarantees; preferred Node.js/TypeScript/PostgreSQL/React is not a finalized stack. Deliver architecture decisions, data/state model, transaction boundaries, API/authorization/idempotency contracts, test strategy and Claude Code implementation tasks. Explicitly separate product decisions from architecture choices.

Amendment-specific contracts: define precise cost and weight units, rounding and missing-data handling, reporting currency and near-expiry horizon; distinguish estimates from actual costs. Preserve weight claims with the same concurrency guarantees as unit capacity. Resolve weight/configuration changes during pending work and actual physical exceptions without concealing stock. Specify recommendation thresholds, evidence and links to existing authorized actions; no autonomous inventory mutation. Keep spatial metadata simple. These are unresolved details, not implicitly approved policies. P1 renderer, simulator and assistant must not block foundation or introduce mandatory infrastructure. DOC-01 runs in parallel; benchmark findings do not silently expand scope.

Resolve before affected implementation: inventory/custody identity and ledger/balance representation; reservation deficit attribution and deterministic recovery; FIFO/FEFO tie-break and tracking validation; capacity/source claims and release lifecycle; task confirmation and cancellation concurrency; receipt/QC/rejected removal and unexpected physically arrived goods reconciliation; expiry after pick/pack and return eligibility; physical uncertainty and safe retry UX; operation identity scope/payload matching; role and assignment matrix; demand horizon/backlog overlap and missing history treatment; productivity units and forecast order-count conversion. Preserve approved rules; if a material product policy must change, seek owner approval rather than silently deciding. These details need not block unrelated foundation tasks. Do not claim offline/hardware/safety certification.

Suggested sequencing (architecture may refine): foundation/auth/inventory transactions/test harness; inbound/QC/putaway vertical slice; reservations and inventory adjustments; outbound pick/pack/stage/dispatch and cancellation; planning, cost visibility, intelligence and spatial metadata; independent adversarial review and demo. Every slice includes UI/API/tests where applicable. No parallel edits to unstable shared contracts.
