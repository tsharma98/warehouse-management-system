# Milestone 02 — Foundational requirements discovery handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

Date: 2026-12-13. Baseline: 4e8f3d3. Status: proposals only; owner approval required. This is a discovery artifact, not a replacement for REQUIREMENTS.md, ARCHITECTURE.md or DECISIONS.md.

## Context and objective
Build a working end-to-end WMS for Fynd CTPO Jigar Dafda. Target Dec 15; submission Dec 16. Owner Tanishk Sharma has backend commerce/logistics experience. ChatGPT supports discovery/design, Claude Code implements, Codex independently reviews and tests. Repository is authoritative: https://github.com/tsharma98/warehouse-management-system. Five of ten learning modules and all five hypothetical exercises completed; 42 candidate domain rules in DOMAIN.md. No application code or tests reported. Remaining learning runs alongside development, not as a prerequisite.

## Proposed functional requirements for prioritization
Priority labels are recommendations, not decisions. Choose the smallest complete workflow; do not treat every mapped rule as mandatory for P0.

| ID | Proposed priority | Capability and minimum acceptance evidence | Domain rules |
|---|---|---|---|
| C-F01 | P0 | Warehouse, SKU, location and basic capacity/status configuration; reject incompatible/blocked destinations and invalid quantities | DR-001,005,014,022 |
| C-F02 | P0 | Expected inbound and partial receiving; distinguish expected, arrived, accepted and disputed quantities; duplicate receipt retry does not add stock | DR-007–013,026 |
| C-F03 | P0 | Basic QC/restricted stock and disposition; held goods not pickable and remain accountable until actual removal | DR-008–011,023 |
| C-F04 | P0 | Directed putaway/internal transfer; source/destination validation, quantity conservation, concurrent task protection and exception recovery | DR-014–021,028 |
| C-F05 | P0 | Inventory by SKU/location/status and applicable tracking attributes; show on-hand, commitments and available quantities separately; explain changes | DR-015,018,022–025 |
| C-F06 | P0 | Outbound order reservation/allocation, basic eligibility and deterministic selection; simultaneous orders cannot overcommit | DR-016,023,024,027,036 |
| C-F07 | P0 | Manual directed replenishment and pick dependency; pending tasks cannot overfill destination | DR-017,028,029 |
| C-F08 | P0 | Controlled release, assigned discrete picking, actual quantity/identity confirmation and short-pick exception/reallocation | DR-033–036 |
| C-F09 | P0 | Packing verification, identifiable package, staging, dispatch confirmation; block invalid/cancelled package and duplicate dispatch | DR-034,037–042 |
| C-F10 | P0 | Count/discrepancy reporting, authorized adjustment and commitment revalidation; no blind quantity overwrite | DR-020,025,030,031 |
| C-F11 | P0 | Cancellation before execution and simple controlled return-to-stock after picking/packing; never release inaccessible goods | DR-021,032,041,042 |
| C-F12 | P0 | Manager desktop and worker mobile-friendly task UI with identifier entry/scan simulation and exception reporting; actual hardware status disclosed | DR-006,034,040 |
| C-F13 | P1 | Configurable FEFO/FIFO and minimum shelf-life, batch traceability through shipment; consider promoting minimum batch support to P0 for grocery demo | DR-015,016,022,027,034 |
| C-F14 | P1 | Serial-specific workflows, duplicate identifier exception, handling-unit splitting; decide whether P0 requires a minimal serial path | DR-011,015,022,034 |
| C-F15 | P1 | Min-max/demand replenishment automation; simple priority queue and operational metrics | DR-006,028,029,033 |
| C-F16 | P1 | Authorized partial shipment and outstanding-demand reconciliation; choose explicit hold-only fallback if deferred | DR-035,038–040 |
| C-F17 | P2 | Future space reservations, projected occupancy, advanced dock/resource planning | DR-002–006 |
| C-F18 | P2 | Batch/cluster/zone picking, wave optimization, advanced slotting, multi-owner/3PL and carrier/ERP integrations | DR-001,006,014,022,033,037 |

P0 above is intentionally a starting discussion; it may still be too large for the deadline. Prefer a minimal version of each critical step, not elaborate workflows. Do not claim compliance, real integration or optimized throughput without evidence.

## Proposed non-functional requirements and acceptance checks

| ID | Proposed priority | Acceptance evidence |
|---|---|---|
| C-N01 | P0 | Atomic inventory changes and state transitions; rejected request leaves no partial balance/task mutation |
| C-N02 | P0 | Concurrent reservations and movements respect stock/capacity; test simultaneous requests with insufficient combined resource |
| C-N03 | P0 | Stable operation identity and transactional idempotency; replay receipt/move/dispatch including lost-response cases; reject incompatible replay payload |
| C-N04 | P0 | Role/warehouse authorization enforced server-side; worker cannot authorize loss or access unassigned restricted work; audit actor/reason/time/reference |
| C-N05 | P0 | Recoverable physical uncertainty: incomplete work remains accountable; no automatic reversal of physical movement; revalidate commitments after losses |
| C-N06 | P0 | Reproducible setup, seeded demo, clear manager/worker workflows, validation errors and documented limitations; actual test results recorded |
| C-N07 | P1 | Defined performance targets and measured representative workload; no unsupported scale claims |
| C-N08 | P1 | Connectivity resilience beyond safe retry, accessibility polish and monitoring; full offline sync only if justified |

## Invariants to carry into architecture
- Nonnegative physical recorded balances per supported identity dimension; no creation/destruction through internal transfers. Include in-transit and packed/staged custody in totals.
- Prevent new commitments beyond eligible available stock; genuine loss may create an explicit reservation deficit requiring recovery, not silent cancellation or fake stock.
- Never count the same commitment twice as stock moves between storage and fulfilment. Restricted stock is not ordinary pickable stock.
- Enforce capacity against occupancy plus valid pending incoming capacity; actual physical occupancy must be rechecked. Source and destination reservations must have clear lifecycle.
- Maintain identity, UOM and traceability across moves; serial uniqueness policy must permit investigation of conflicting observed identifiers without erasing physical custody.
- Retry logical confirmation, not physical action. Authorization, idempotency record, state mutation and inventory effects must be coordinated. Exact mechanism TBD.
- Separate shipment handover, reservation release, cancellation and return-to-stock; state transitions reflect physical facts.

## Implementation-critical questions (owner decisions required)

| Question | Suggested timeboxed baseline (not approved) | Why it matters |
|---|---|---|
| Reference warehouse and tenancy? | One manual warehouse, one owner, configurable zones; model identity without full 3PL | Master data and authorization |
| Product types and tracking? | Ambient goods, integer each units, optional batch/expiry with realistic test cases; serial scope explicitly decide | Balance keys and traceability |
| Inbound integration and approval? | Locally created expected receipt/PO-like demand; partial receipt, basic pass/hold/reject; no external ERP | Document model and quantity semantics |
| Capacity and compatibility? | Simple per-location unit limit for homogeneous SKU locations or explicitly defined equivalent units; blocked locations; no claim of physical volume/safety compliance | Prevent invalid placement |
| Reservation granularity and policy? | Existing eligible stock only; deterministic allocation at explicit location/batch level for simpler implementation; protect commitments on replenishment | Concurrency, allocation model |
| Expiry semantics? | Define reference date (pick/dispatch/delivery), minimum shelf life and deterministic tie-break; no unvalidated regulatory policy | FEFO correctness |
| Picking/replenishment? | Discrete orders; manual replenishment from reserve to allowed pick face; task dependencies; optional direct picking explicitly decide | Work states and scope |
| Partial fulfilment and shortages? | Support short-pick report and reallocation; if partial shipment deferred, hold incomplete shipment and show remaining demand | Order and shipment transitions |
| Custody and package model? | Order may have multiple identifiable packages; dispatch confirmed once at actual handover; clarify whether multiple shipments P0 | Inventory deduction boundary |
| Cancellation and corrections? | Before work release commitments; after physical work block dispatch and perform verified return; supervisor-only adjustment | Compensation and audit |
| Count concurrency? | Targeted location freeze/reconciliation with pending tasks handled explicitly | Prevent false loss |
| User roles and scanning? | Manager/worker roles, role-gated exception approvals, responsive worker flow, keyboard-wedge/manual simulated scans; no hardware claims | UX and security |
| Nonfunctional limits? | Define demo workload, test and acceptance gates; choose simplest transactional architecture | Time and reliability |

Later discovery: returns after dispatch, specialized safety/cold/hazard storage, demand/seasonal spikes, workforce forecasting, automation, GS1 and actual scanner workflows, Fynd/Oracle comparison. Timebox by implementation impact. Record assumptions and exclusions explicitly.

## Proposed implementation sequence (subject to approved contracts)
1. Core identities, role checks, inventory transaction/state contracts, seed data and test harness.
2. Inbound receipt/QC/putaway vertical slice: manager and worker views, audit and tests.
3. Inventory visibility/reservation/replenishment/count vertical slice, concurrency and retry tests.
4. Outbound release/pick/pack/stage/dispatch vertical slice, short-pick and cancellation recovery.
5. Integrate, run end-to-end scenarios and independent Codex review; fix critical defects; demo and submission evidence. Parallelize only on stable contracts and separate worktrees.

## Copyable prompt for Product Requirements conversation

You are the Product Requirements conversation for the Fynd WMS assessment. Foundational discovery Modules 01–05 is complete; deadline Dec 16, target Dec 15, current date Dec 13, 2026. No code implementation reported. The owner explicitly approved incremental development after Module 05; Modules 06–10 continue alongside implementation. Do not restart domain research or wait for all ten modules.

Repository: https://github.com/tsharma98/warehouse-management-system. Baseline for Milestone 02 is 4e8f3d3; use the latest owner-reported pushed commit when supplied and inspect accessible files. Read PROJECT_BRIEF, DOMAIN, AI_JOURNAL, PROGRESS, MILESTONE_02_HANDOFF, REQUIREMENTS, DECISIONS and AGENTS/CLAUDE instructions. Distinguish current repository content from assumptions. DOMAIN contains DR-001–042; these are candidate rules, not approved scope. The handoff lists proposed capabilities, invariants, acceptance evidence and unresolved questions.

Your task: act as a pragmatic product manager and domain-aware engineer. Timebox foundational product definition, resolve only material blocking questions with the owner, challenge the proposed P0 scope against the deadline, and define complete end-to-end workflows (receipt/QC/putaway/inventory/reservation/replenishment/pick/pack/dispatch), exception paths and role-specific UX. Decide P0/P1/P2 explicitly with rationale; preserve inventory consistency, audit, concurrency, idempotency and physical reconciliation. Distinguish real functionality from simulated integrations, future features and unvalidated compliance. Define concrete acceptance criteria and test scenarios, including the five learning exercises where applicable. Produce repository-ready REQUIREMENTS.md updates and an architecture handoff; record owner-approved decisions in DECISIONS.md, update PROGRESS, and identify changes required to TEST_PLAN. Do not finalize technology or architecture prematurely. Once foundational contracts are approved, enable Claude Code implementation and Codex independent validation in parallel where safe. Provide an actionable scope and immediate next steps, not another lengthy learning roadmap. Never fabricate implementation or test evidence.
