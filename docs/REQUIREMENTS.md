# Requirements

> **Implementation status, 2026-12-15:** every P0 requirement is implemented and tested, with the limits listed in [REQUIREMENTS_AUDIT.md](REQUIREMENTS_AUDIT.md). P1 is deferred. The text below is the approved baseline and is unchanged, including its wording "pending" and "planned".

> **Owner decisions, 2026-12-15:** FR-030 added and approved. FR-001 is accepted for the submission with installation-only warehouse settings as an explicit limitation ([audit](REQUIREMENTS_AUDIT.md)); its text below is unchanged.

> **Proposed, 2026-12-15:** NFR-009 (uncertain-operation handling) is recorded as a proposal, with D-042 accepted in principle and D-043 approved as a direction. It is not implemented and not binding as a requirement. RV-02 remains open.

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
| FR-024 | Spatial location metadata sufficient for future viewer (e.g. coordinates); configuration and retrieval, no 3D renderer required for P0. *Note 2026-12-16: a 3D logical schematic was later added (UX-03, D-046); it does not use these coordinates and does not fulfil FR-025.* | P0 | Approved | C-F24; D-011 | AT-24 |
| FR-025 | Interactive 3D rack/aisle/location viewer with real inventory, occupancy, restricted status and location drill-down; no physics or layout designer. | P1 (high priority) | Approved | C-F25; D-012 | AT-25 |
| FR-026 | Explicitly simulated automated task executor using the same validation, authorization, state and inventory contracts; no physical equipment integration. | P1 | Approved | C-F26; D-012 | AT-26 |
| FR-027 | Natural-language warehouse assistant grounded in authorized operational data, no bypass of deterministic constraints or independent mutation. | P1 | Approved | C-F27; D-012 | AT-27 |
| FR-028 | Dedicated cycle counting/stocktakes; verify count reconciliation without blind overwrite. | P1 | Approved | C-F10; D-007 | P1-T04 |
| FR-029 | Configurable minimum shelf life and advanced allocation policies; verify configured eligibility. | P1 | Approved | C-F13; D-005 | P1-T05 |
| FR-030 | Interactive 2D schematic of configured zones and locations with load, limits, conditions, work and drill-down. Presents existing data. Does not fulfil FR-025. | Not set by the owner | Approved (owner, 2026-12-15) | [VISUAL_DESIGN_SPEC](VISUAL_DESIGN_SPEC.md) §8 #1; D-040 | `apps/web/tests/e2e/visual.spec.ts`; independent visual review, PASS WITH LIMITATIONS ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)) (FVA-01–03) |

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
| NFR-009 | Uncertain-operation handling. **Proposed behaviour, not implemented:** a command whose outcome is unknown is shown as Uncertain, distinct from Confirmed (stored by the server) and Rejected (proven not recorded); it is never settled by the browser alone, only by a stored outcome, a refusal that proves nothing was recorded, or authorized manual reconciliation (D-041, D-043); a key is applied at most once per warehouse, whoever sends it (D-042). **Implemented today (`c226022`):** saved key and exact request, Retry and Check status only, conflicting actions blocked, sending only as the author; keys unique per user; a browser-only *Discard* after a "no record" answer. Server-side void (C2): deferred. Acceptance criteria: [assessment](RELEASE_SAFETY_01_ASSESSMENT.md) §8 | Not set by the owner | **Proposed.** Directions approved: D-043; D-042 in principle, implementation deferred | D-041; [RELEASE-SAFETY-01](RELEASE_SAFETY_01_ASSESSMENT.md) | None yet. RV-02 open |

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
P1 candidate extensions: dedicated replenishment, cycle count/stocktake, partial/split shipments, multiple packages, post-dispatch returns, advanced shelf-life rules, mixed-SKU storage, blind receiving/over-receipt resolution, supplier returns, camera scanning/hardware validation (*camera scanning later built as UX-01, D-045, and tried by the owner on a smartphone; scanner hardware still not validated*), worker analytics, benchmarks and enhanced monitoring/accessibility. P2/outside assessment: multi-warehouse/owner, interwarehouse transfers, serials, UOM conversion/fractional inventory, volume modelling and structural/rack engineering (simple configured weight limits are P0), dock/yard/long-term space planning, cross-dock, nested handling units, recall automation, formal accounting/costing methods (operational cost estimates P0), future-stock reservations, wave/batch/cluster/zone picking, route/slotting/cartonization optimization, ERP/OMS/ASN/EDI/carrier integrations, delivery tracking, real robotics/conveyors/ASRS/RFID/WCS integrations (simulated execution P1), GS1 parsing, full offline sync, ML/automatic seasonality, automatic scheduling/skills/payroll, enterprise SSO/HA/DR/scaling/certification. 3D viewer, simulated executor and natural-language assistant are P1 as specified above. Specialized temperature monitoring, hazardous segregation and safety/regulatory certification are not implemented; capability tags are illustrative software constraints only. Newly enumerated exclusions are scope boundaries, not owner commitments to future implementation.
## 7. Unresolved policies and architecture boundary
Use approved contracts above and repository agent instructions. Do not restart product discovery. Inspect current repo and report commit. Timebox 45 minutes. Prefer simplest maintainable architecture that satisfies guarantees; preferred Node.js/TypeScript/PostgreSQL/React is not a finalized stack. Deliver architecture decisions, data/state model, transaction boundaries, API/authorization/idempotency contracts, test strategy and Claude Code implementation tasks. Explicitly separate product decisions from architecture choices.

Amendment-specific contracts: define precise cost and weight units, rounding and missing-data handling, reporting currency and near-expiry horizon; distinguish estimates from actual costs. Preserve weight claims with the same concurrency guarantees as unit capacity. Resolve weight/configuration changes during pending work and actual physical exceptions without concealing stock. Specify recommendation thresholds, evidence and links to existing authorized actions; no autonomous inventory mutation. Keep spatial metadata simple. These are unresolved details, not implicitly approved policies. P1 renderer, simulator and assistant must not block foundation or introduce mandatory infrastructure. DOC-01 runs in parallel; benchmark findings do not silently expand scope.

Resolve before affected implementation: inventory/custody identity and ledger/balance representation; reservation deficit attribution and deterministic recovery; FIFO/FEFO tie-break and tracking validation; capacity/source claims and release lifecycle; task confirmation and cancellation concurrency; receipt/QC/rejected removal and unexpected physically arrived goods reconciliation; expiry after pick/pack and return eligibility; physical uncertainty and safe retry UX; operation identity scope/payload matching; role and assignment matrix; demand horizon/backlog overlap and missing history treatment; productivity units and forecast order-count conversion. Preserve approved rules; if a material product policy must change, seek owner approval rather than silently deciding. These details need not block unrelated foundation tasks. Do not claim offline/hardware/safety certification.

Suggested sequencing (architecture may refine): foundation/auth/inventory transactions/test harness; inbound/QC/putaway vertical slice; reservations and inventory adjustments; outbound pick/pack/stage/dispatch and cancellation; planning, cost visibility, intelligence and spatial metadata; independent adversarial review and demo. Every slice includes UI/API/tests where applicable. No parallel edits to unstable shared contracts.


## 8. Accepted Milestone 04 policy amendments (D-028)
Owner approved all BP-01–32 and review resolution groups A–G on 2026-12-13. This section resolves §7 where specified; original FR/NFR/INV priorities and AT IDs remain binding.

| ID | Approved policy |
|---|---|
| BP-01 | Reject planned placement into weight-constrained locations if any relevant stock weight is unknown. Allow locations without weight limit subject to other constraints. |
| BP-02 | Store integer grams; display grams or kilograms. |
| BP-03 | Reject capacity, weight or compatibility configuration changes that invalidate existing stock or pending reservations; resolve dependencies first. |
| BP-04 | Record real physical violations; restrict affected stock and block further planned incoming movements until resolved. |
| BP-05 | FEFO: earliest expiry, earliest receipt timestamp, stable balance ID. |
| BP-06 | FIFO: earliest receipt timestamp, stable balance ID; preserve receipt age across internal movements. |
| BP-07 | Expiry after reservation: invalidate affected backing, record deficit, hold for reallocation. |
| BP-08 | Expiry after pick/pack: block dispatch, retain custody, hold and require authorized recovery before replacement. |
| BP-09 | Return to stock requires physical verification of identity, quantity, condition, expiry and destination compatibility. |
| BP-10 | Loss consumes uncommitted stock first; preserve oldest reservations first if commitments affected. |
| BP-11 | Require batch identifiers for batch-tracked SKU, expiry for expiry-tracked SKU; reject conflicting existing batch metadata. |
| BP-12 | Unexpected goods not physically accepted: discrepancy only, no increase to inventory. |
| BP-13 | Unexpected goods physically accepted: separate restricted custody; do not increase confirmed expected receipt quantity. |
| BP-14 | Unexpected uncatalogued SKU: unidentified physical discrepancy with observed identifiers/quantity; manager identification before conversion to SKU-level inventory. |
| BP-15 | Manager-authorized reconciliation or verified removal of unexpected goods; never automatically eligible. |
| BP-16 | Short pick: actual picked quantity and discrepancy; not automatic loss. |
| BP-17 | Uncertain execution: retain last verified custody and relevant claims pending manager reconciliation. |
| BP-18 | Manager may self-assign and execute via same validation as worker. |
| BP-19 | Manager may reassign unstarted tasks; started/uncertain require reconciliation first. |
| BP-20 | No role bypasses inventory, expiry or physical verification rules. |
| BP-21 | Daily demand = historical non-cancelled order units/lookback days; projected units = ceil(daily demand × horizon days × (1+uplift)). Default 7 completed local calendar days lookback, 7-day horizon, 0% uplift. |
| BP-22 | Known zero-demand days count; missing coverage is not zero. Insufficient history labelled low confidence or unavailable. Synthetic history labelled. |
| BP-23 | Forecast is additional future demand excluding existing orders. Add unbacked backlog separately for shortage; backed commitments excluded because available stock already excludes them. No speculative future receipts. |
| BP-24 | Receiving/putaway/picking units/hour, packing orders/hour. Configurable assumptions, not industry benchmarks. Forecast order count uses historical average units/order; existing orders actual counts. |
| BP-25 | Sum workload/productivity worker-hours; ceil(total hours/productive shift hours) for pooled workers over common planning window; compare available workers. |
| BP-26 | Configurable warehouse currency default INR; no FX. |
| BP-27 | Exact PostgreSQL numeric costs/rates, four decimal places; displayed INR totals two decimals. |
| BP-28 | Unknown cost and affected quantity explicitly reported, not silently zero. |
| BP-29 | Snapshot configured unit cost when authorized loss recorded. |
| BP-30 | Current valuation uses current configured SKU cost, not accounting valuation. |
| BP-31 | Near-expiry horizon configurable default seven calendar days, excluding expired. |
| BP-32 | Deterministic recommendation triggers below; read-only, evidence and links to authorized workflows. |

## Role matrix approved with BP-18–20
Manager configures, creates inbound/outbound orders, reserves/releases, creates/assigns tasks, resolves exceptions, adjusts/cancels, sees full inventory/audit/finance/planning. Worker sees own assigned tasks, task-relevant stock and reports own task discrepancies. Both execute only their assigned tasks, no universal manager bypass. Manager reports exceptions as authorized.

## BP-32 recommendation rules
- Shortage > 0: review inbound requirements.
- Near expiry within configured horizon: prioritize eligible FEFO allocation.
- Expired physical stock > 0: inspect/reconcile restricted stock.
- Required workers > available: review staffing/assignments.
- Effective unit or weight utilization >=85%: review alternate storage; >=100%: prevent capacity-increasing moves; >100%: reconcile physical placement. Review interaction of full-weight vs zero-weight items and already reserved confirmation, without silently altering policy.
- Commitment deficit >0: review/reallocate affected order.
- Open physical discrepancy: investigate custody.

Financial quantities × configured unit cost for physical, available, damaged and near-expiry estimates; loss × cost snapshot; labour hours × hourly rate. Damaged/near-expiry overlap physical value and potentially each other; not additive losses. Unknown costs explicitly disclosed. No independent mutation.


### Accepted review clarifications (supersede ambiguous wording above)
- A: Immutable receipt layers, explicit commitment custody, derived task claims, restricted unidentified stock counted in occupancy and atomically converted, original arrival age retained.
- B: Coarse lifecycle and derived progress/hold, mandatory start, explicit repack/recovery, no manual hold feature.
- C: Short pick retains backing and freezes doubtful stock; no automatic loss. Unstarted claims may be reduced; started uncertainty is retained and frozen. Verified complete actual departure despite cancellation is recorded once, order DISPATCHED and cancellation unsuccessful. No partial shipment authorization.
- D: Lazy command-time expiry conversion and read-time detection, injected clock, verified single-step recovery; replacement after affected custody recovered.
- E: Contiguous history coverage, covered-day denominator, local creation date, distinct-order packing estimate, separately labelled synthetic demand, one available-worker count. BP-25 denominator = productive hours/day × planning days. No invented order size or missing history.
- F: Capacity limits where configured; full utilization blocks net additional consumption, not valid claim conversion. Unknown weight utilization unknown. Physical violations remain accountable.
- G: Private schema, exact numeric transport, explicit migrations, invariant oracle and real concurrency tests; AT-01–24 all P0.
See ARCHITECTURE.md for detailed contracts. Unresolved abnormal partial actual departure and unknown receipt age for positive adjustments must be escalated before affected implementation; neither is authority for partial dispatch or invented age. **Update 2026-12-14:** the owner resolved unknown receipt age for positive adjustments, blocked-location allocation and the unidentified-goods representation in [D-035](DECISIONS.md). Abnormal partial actual departure remains unresolved.

## 9. Experimental extension — dedicated replenishment (REP-01 to REP-05)

> Owner-authorized optional phase (2026-12-16), **not part of the assessment submission** (`v1.0.0-assessment`). Implements the approved P1 intent of **FR-007** and **FR-015** on `claude/replenishment` only; automatic task assignment (AUTO-01/02) belongs to Codex. Decisions D-050–D-054 are **Proposed**. Status of every row: **implemented and author-validated on the branch; not independently reviewed; not merged or deployed.** Tests: [TEST_PLAN](TEST_PLAN.md) §8 REPLENISHMENT.

| ID | Requirement and acceptance criteria | Source | Tests |
|---|---|---|---|
| REP-01 | Picking strategy DIRECT (default) or DEDICATED; STORAGE locations are reserve or forward-pick; one policy per pick face with SKU, min, max, enabled, threshold and demand switches. Refuses: min ≥ max, negative min, inactive SKU, a location that is not an active forward-pick STORAGE, incompatible capabilities, another SKU at the face, max above unit capacity or weight limit (unknown weight fails closed). Manager only, versioned, idempotent, audited. | FR-007; D-050, D-051 | `replenishment-config.int.test.ts` (9) |
| REP-02 | Planning: min-max (level = available + incoming < min → toward max) and demand (open demand above available + incoming); one task per reserve source in FEFO/FIFO order; no duplicates while work is incoming; bounded by max, capacity, weight and source stock; shortages and no-room reported with an explanation; planning never moves stock. | FR-015; D-052 | `replenishment-planning.int.test.ts` (12), P1-T02 |
| REP-03 | A planned REPLENISHMENT task runs through the existing lifecycle with manual assignment: assignee-only start and confirmation with source, SKU, batch and destination scans before any write; partial confirmations; exceptions, close short and cancellation; conserved stock and traceable movements; source rechecked (expired, frozen, blocked refused). | FR-007; D-051, D-054 | `replenishment-execution.int.test.ts` (8) |
| REP-04 | DEDICATED: SKUs with an enabled policy reserve only pick-face stock; an order that does not fit waits with an explicit reason and triggers planning; arrival reserves waiting orders strictly FIFO per SKU without permanent blocking; picking starts only after release of a reserved order; direct picking unchanged for DIRECT and for SKUs without a policy. | FR-007; D-053 | `replenishment-outbound.int.test.ts` (6), P1-T01 |
| REP-05 | Manager page and worker task view in the existing design system, without fabricated figures; control tower and 3D view unchanged. | FR-007, FR-015 | `replenishment.spec.ts` (2), web unit tests |

**Known limitations:**
- A single order line above the sum of the SKU's pick-face maxima can never be reserved whole under dedicated picking. It is flagged, not solved.
- Switching to DEDICATED does not move existing commitments.
- Release stays manual (FR-008).
- No automatic assignment on `claude/replenishment`; it is integrated on `feature/operational-automation` (INT-01 below).

## AUTO-01/02 — experimental extension (owner authorized, 2026-12-16)

**Status: Approved for isolated implementation by the owner's AUTO-01/02 task.** Assessment scope and submission remain frozen.

- Warehouse MANUAL default; explicit AUTOMATIC opt-in; preserve manual assignment/reassignment.
- Reuse active user/membership eligibility and existing OPEN-task assignment command. Add explicit manager-maintained availability for automatic assignment (default false); no inferred shifts, qualifications or zone permissions.
- Assign only executable, unassigned OPEN work. Order by existing queue age then task ID (no stored priority exists); choose least active-task workload then stable user ID. Never replace an existing assignee.
- Audit decisions and manager configuration/availability changes through the command kernel. Expose configuration, availability, unassigned reasons and a manager allocation action on Tasks.
- Evaluate after successful lifecycle commands in automatic mode; manager action handles time-only/external changes. Generic executable/worker eligibility providers support future integrated task types; unknown types fail closed. No replenishment/inventory policy implementation.
- Acceptance: the eleven scenarios in the owner's prompt; evidence in TEST_PLAN and AUTO_ASSIGNMENT_HANDOFF.

## INT-01 — Operational automation integration (owner authorized, 2026-12-16)

**Status:** the owner's operational directions are recorded as D-055 (Accepted). The integration design is D-056 (Proposed). Implemented and author-validated on `feature/operational-automation`; not independently reviewed, merged or deployed. Handoff: [OPERATIONAL_AUTOMATION_HANDOFF](OPERATIONAL_AUTOMATION_HANDOFF.md).

| ID | Requirement | Source | Verified by |
|---|---|---|---|
| INT-01a | With automatic assignment enabled and eligible members available, executable REPLENISHMENT tasks (threshold or demand) and PICK, PACK, STAGE and DISPATCH tasks created without an assignee are assigned automatically, in the creating transaction. | D-055, D-056 | `operational-automation.int.test.ts` (full flow) |
| INT-01b | Unusable replenishment work (expired, frozen or short reserve stock; blocked or inactive locations) is not assigned and shows the reason. | D-056 | `operational-automation.int.test.ts` (provider) |
| INT-01c | With no eligible member, the work stays unassigned with a reason, and manual assignment still works. | D-055 | `operational-automation.int.test.ts` (no eligible worker) |
| INT-01d | Waiting orders are reserved automatically after replenishment; release stays an explicit manager command. | D-055, D-053 | `operational-automation.int.test.ts` (full flow) |
| INT-01e | MANUAL mode and DIRECT picking (the defaults) behave as submitted. | D-055 | `operational-automation.int.test.ts` (manual), the assessment demo walkthrough, the full regression suites |
| INT-01f | Migrations install cleanly and upgrade an assessment-schema database without changing its data. | D-056 | `migrations.int.test.ts`, local upgrade check (TEST_PLAN INT-01) |

**Known limitation (preserved):** demand above the combined pick-face maxima of a SKU cannot be reserved whole under dedicated picking (D-053).


## INT-02 review corrections (owner explicitly authorized, 2026-12-16)

Resolve REVIEW-REP-01 R01–R04 without new features: share effective configured pick-face capacity between planning/oversize reporting/waiting-order progression; preserve outstanding work across source-role edits; permit authorized versioned policy deactivation when its location is unusable; distinguish unfulfilled shortage/blocked/no-room results from covered needs. Preserve claims, physical conservation, transaction/authentication/assignment/audit controls, explicit picking release and assessment defaults. Acceptance scenarios are the genuine review reproductions; add focused regressions plus integrated and migration rehearsal evidence. Existing proposed decisions remain proposed.

Final extended-demo integration (owner request, 2026-12-16): combine exact 17b0d2e + 930bb2d, preserve source/assessment refs, validate isolated population and automation. Owner requests executable hosted FC01 population instructions without agent-hosted access; add explicit non-resetting existing-database operator mode because the source seeder is intentionally local-only. Default local guards remain. No optional automation seed extension.
