# Milestone 03 — Architecture handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

Owner approved all seven groups and eight amendments on 2026-12-13. Baseline ffacf68; target Dec 15, deadline Dec 16. No implementation or tests reported. Canonical D-003–D-012; FR-001–029 (candidate aliases in requirements).

Owner's handwritten interview keywords, reproduced verbatim (incomplete notes, not a transcript or proof of mandatory requirements):

```text
cold, bomb, automated, manual
setup -> implementation
pick -> pack
scan
financial
safety
heavy weight
hazardous
forecasting
basics -> a few
intelligent system on top of it
garthners
fully working system
multiple interfaces
3D
```

Interpretation: financial may refer to several different cost functions; Gartner is the likely referent of “garthners”; “bomb” is an ambiguous example of specialized storage, not authorization to model explosives handling or claim compliance. The approved response is a correct core WMS with operational intelligence, estimated financial visibility, configurable weight constraints and spatial metadata; 3D, simulated automation and natural-language assistance are optional extensions. Benchmarking is parallel research, not proof of Gartner alignment. No full Gartner report review is evidenced in this artifact.

P0 means required for submission; P1 means optional only after P0 validation; P2 means outside assessment implementation. Candidate IDs retained for traceability to MILESTONE_02_HANDOFF.md. One manual warehouse, one owner, integer base units, manager desktop and worker mobile. Complete local inbound-to-dispatch lifecycle.

| ID | Priority | Requirement and minimum acceptance |
|---|---|---|
| C-F01 | P0 | Configure warehouse, zones, receiving/QC/storage/packing/staging locations, SKUs, unique identifiers, active/blocked status, storage requirements/capabilities and homogeneous SKU storage unit capacity. Reject incompatible destinations and invalid quantities. |
| C-F02 | P0 | Manager creates inbound expectation; worker confirms partial receipts against expected SKU/quantity. Distinguish expected, received and disputed quantities; report excess/unexpected stock, reject normal receipt confirmation for it; manager may close short explicitly. Retry does not duplicate receipt. |
| C-F03 | P0 | QC pass/hold/reject by quantity. Restricted goods remain accountable; rejected goods leave custody only on authorized actual removal. |
| C-F04 | P0 | Directed putaway and controlled recovery moves. Reserve destination capacity on task creation, validate source/destination/identity/quantity on confirmation, conserve custody, prevent duplicate or concurrent over-allocation. |
| C-F05 | P0 | View physical on-hand, eligible stock, reserved stock, available stock, fulfilment custody, restricted stock and deficits by applicable identity/location/status. Explain changes through audit. |
| C-F06 | P0 | Reserve entire order atomically from existing eligible storage at location/SKU/batch granularity or hold without new partial allocation. Deterministic FEFO/FIFO; concurrent demand cannot overcommit. |
| C-F07 | P1 | Dedicated replenishment and dependencies; P0 directly picks eligible storage. Pending capacity protection stays P0. |
| C-F08 | P0 | Explicit release after reservation, assigned discrete picking, actual quantity and identifier validation, partial pick, discrepancy reporting, reallocation or hold. |
| C-F09 | P0 | Verify complete contents, one identifiable logical package and shipment per order, explicit staging location, confirmed actual handover. No incomplete/cancelled dispatch; deduct once. |
| C-F10 | P0/P1 | P0 authorized adjustments with reason and concurrency protection, discrepancy and commitment revalidation; P1 dedicated cycle counting/stocktakes. |
| C-F11 | P0 | Cancel before execution or recover picked/packed/staged goods via verified physical return before making stock eligible. Block dispatch during cancellation; no post-dispatch cancellation. |
| C-F12 | P0 | Manager setup, orders, inventory/audit, dashboard, assignments, exceptions and planning; worker assigned task queue, scan/manual input, confirmations and exception reporting. Backend authorization. |
| C-F13 | P0/P1 | P0 SKU optional batch/expiry tracking, FEFO for expiry-tracked goods and FIFO otherwise; exclude expired stock at allocation, pick and dispatch using warehouse local date (expiry <= today is ineligible). P1 configurable minimum shelf life and advanced policies. |
| C-F14 | P2 | Full serial lifecycle and handling-unit splitting. |
| C-F15 | P1 | Automated replenishment and advanced operational prioritization/metrics. |
| C-F16 | P1 | Partial shipment and remaining-demand reconciliation; P0 hold incomplete orders. |
| C-F17 | P2 | Long-term space, projected occupancy and dock planning; immediate pending incoming capacity remains P0. |
| C-F18 | P2 | Advanced picking/slotting, real physical automation, multi-warehouse/owner and external integrations. |
| C-F19 | P0 | SKU moving-average demand forecast from non-cancelled historical order demand (not dispatch only), default seven-day lookback, configurable horizon and promotional uplift, available-stock comparison and projected shortage; synthetic demo history labelled. |
| C-F20 | P0 | Estimate receiving, putaway, picking and packing labour using workload / configurable productivity per operation, sum worker-hours and ceil(hours/productive shift hours); compare available workers, show gap, manual assignment. Avoid duplicate known/forecast demand. |

| C-F21 | P0 | Financial estimates: configured SKU unit cost and hourly labour cost; on-hand/available/damaged/near-expiry value, inventory loss value and estimated labour cost. Show currency and assumptions; not accounting or audited valuation. |
| C-F22 | P0 | Unified Warehouse Intelligence Centre: projected shortages, expiry exposure, workforce gaps, storage utilization including pending capacity, and actionable rule-based recommendations linked to underlying data. No autonomous mutation; manager uses authorized existing workflows. |
| C-F23 | P0 | Optional SKU unit weight and location maximum supported weight; enforce actual plus pending incoming weight alongside unit capacity at reservation and confirmation. Configured limits are illustrative, not certified engineering/safety limits. |
| C-F24 | P0 | Spatial location metadata sufficient for future viewer (e.g. coordinates); configuration and retrieval, no 3D renderer required for P0. |
| C-F25 | P1 (high priority) | Interactive 3D rack/aisle/location viewer with real inventory, occupancy, restricted status and location drill-down; no physics or layout designer. |
| C-F26 | P1 | Explicitly simulated automated task executor using the same validation, authorization, state and inventory contracts; no physical equipment integration. |
| C-F27 | P1 | Natural-language warehouse assistant grounded in authorized operational data, no bypass of deterministic constraints or independent mutation. |

DOC-01 — parallel targeted benchmarking of Fynd, SAP EWM, Oracle WMS, Manhattan Active WM, Infor WMS and Dynamics 365; investigate Gartner Magic Quadrant and Critical Capabilities where accessible. Cite official sources and distinguish observed features from inference; no unsupported rankings or alignment claims. Do not gate implementation on this research.

| ID | Priority | Acceptance |
|---|---|---|
| C-N01 | P0 | Atomic mutations and state transitions; failed request leaves no partial effects. |
| C-N02 | P0 | Concurrent stock and capacity requests cannot overcommit new resources. |
| C-N03 | P0 | Stable logical operation identity; transactional idempotency, identical retry safe, incompatible replay rejected. |
| C-N04 | P0 | Server-side role/warehouse/assignment authorization; attributable audit actor, time, reason/operation and reference. |
| C-N05 | P0 | Uncertain physical work remains accountable; no automatic physical reversal; revalidate commitments after loss. |
| C-N06 | P0 | Reproducible setup, seeded demo, usable manager/worker flows, clear errors, documented limitations and actual validation results. |
| C-N07 | P1 | Formal performance targets and representative benchmarks. |
| C-N08 | P1 | Enhanced resilience, monitoring and accessibility; full offline sync outside P0. |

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

## Demo
Configure milk (chilled, batch/expiry), rice (ambient, batch/expiry), detergent (ambient, chemical-compatible). Configure locations and workers. Expect 100 milk, receive 90 (10 outstanding), QC accept 80 and hold 10. Reject ambient putaway; place 80 across two eligible expiry batches in chilled storage. Forecast promotional demand and labour. Reserve 30 milk FEFO, release, assign, pick by scan, pack, stage, hand over. Physical stock 90 until dispatch, then 60 (50 available + 10 held). Replay dispatch, still 60. Show audit. Add configured cost and weight data; demonstrate rejected overweight putaway, estimated stock/loss/labour values, actionable intelligence and location spatial metadata. Optional P1 viewer/executor/assistant only if actually implemented and validated. Demonstrate shortage, cancellation, capacity contention and deficit in independent scenarios/tests.

## Exclusions
P1 candidate extensions: dedicated replenishment, cycle count/stocktake, partial/split shipments, multiple packages, post-dispatch returns, advanced shelf-life rules, mixed-SKU storage, blind receiving/over-receipt resolution, supplier returns, camera scanning/hardware validation, worker analytics, benchmarks and enhanced monitoring/accessibility. P2/outside assessment: multi-warehouse/owner, interwarehouse transfers, serials, UOM conversion/fractional inventory, volume modelling and structural/rack engineering (simple configured weight limits are P0), dock/yard/long-term space planning, cross-dock, nested handling units, recall automation, formal accounting/costing methods (operational cost estimates P0), future-stock reservations, wave/batch/cluster/zone picking, route/slotting/cartonization optimization, ERP/OMS/ASN/EDI/carrier integrations, delivery tracking, real robotics/conveyors/ASRS/RFID/WCS integrations (simulated execution P1), GS1 parsing, full offline sync, ML/automatic seasonality, automatic scheduling/skills/payroll, enterprise SSO/HA/DR/scaling/certification. 3D viewer, simulated executor and natural-language assistant are P1 as specified above. Specialized temperature monitoring, hazardous segregation and safety/regulatory certification are not implemented; capability tags are illustrative software constraints only. Newly enumerated exclusions are scope boundaries, not owner commitments to future implementation.

## Architecture instructions
Use approved contracts above and repository agent instructions. Do not restart product discovery. Inspect current repo and report commit. Timebox 45 minutes. Prefer simplest maintainable architecture that satisfies guarantees; preferred Node.js/TypeScript/PostgreSQL/React is not a finalized stack. Deliver architecture decisions, data/state model, transaction boundaries, API/authorization/idempotency contracts, test strategy and Claude Code implementation tasks. Explicitly separate product decisions from architecture choices.

Amendment-specific contracts: define precise cost and weight units, rounding and missing-data handling, reporting currency and near-expiry horizon; distinguish estimates from actual costs. Preserve weight claims with the same concurrency guarantees as unit capacity. Resolve weight/configuration changes during pending work and actual physical exceptions without concealing stock. Specify recommendation thresholds, evidence and links to existing authorized actions; no autonomous inventory mutation. Keep spatial metadata simple. These are unresolved details, not implicitly approved policies. P1 renderer, simulator and assistant must not block foundation or introduce mandatory infrastructure. DOC-01 runs in parallel; benchmark findings do not silently expand scope.

Resolve before affected implementation: inventory/custody identity and ledger/balance representation; reservation deficit attribution and deterministic recovery; FIFO/FEFO tie-break and tracking validation; capacity/source claims and release lifecycle; task confirmation and cancellation concurrency; receipt/QC/rejected removal and unexpected physically arrived goods reconciliation; expiry after pick/pack and return eligibility; physical uncertainty and safe retry UX; operation identity scope/payload matching; role and assignment matrix; demand horizon/backlog overlap and missing history treatment; productivity units and forecast order-count conversion. Preserve approved rules; if a material product policy must change, seek owner approval rather than silently deciding. These details need not block unrelated foundation tasks. Do not claim offline/hardware/safety certification.

Suggested sequencing (architecture may refine): foundation/auth/inventory transactions/test harness; inbound/QC/putaway vertical slice; reservations and inventory adjustments; outbound pick/pack/stage/dispatch and cancellation; planning, cost visibility, intelligence and spatial metadata; independent adversarial review and demo. Every slice includes UI/API/tests where applicable. No parallel edits to unstable shared contracts.

Authoritative canonical IDs and status: REQUIREMENTS.md and DECISIONS.md. Candidate IDs above are historical aliases.
