# Domain Knowledge

> Status: Milestone 02 learning completed (Modules 01–05, 2026-12-13). Discovery only; no product requirements or architecture approved. Baseline: 4e8f3d3.

Confidence tags: `Verified` (authoritative source supports the stated finding) · `Unverified` (not adequately checked) · `Assumption` (hypothesis or proposed control). Vendor behavior is not a universal industry mandate. Candidate rules retain the DR identifiers used in learning; requirement mappings remain pending.

## 1. Research log
| ID | Topic | Status | Summary link |
|---|---|---|---|
| R-001 | Warehouse fundamentals and infrastructure | Done | [3.1](#31-warehouse-operations-and-readiness) |
| R-002 | Inbound receiving and inspection | Done | [3.2](#32-inbound) |
| R-003 | Putaway and internal movements | Done | [3.3](#33-putaway-and-internal-movements) |
| R-004 | Inventory, accuracy and replenishment | Done | [3.4](#34-inventory-accuracy-and-replenishment) |
| R-005 | Outbound | Done | [3.5](#35-outbound) |
| R-006 | Returns and exceptions | Not started | |
| R-007 | Specialized storage and safety | Not started | |
| R-008 | Workforce and demand planning | Not started | |
| R-009 | Interfaces and automation | Not started | |
| R-010 | End-to-end synthesis | Not started | |

## 2. Terminology
| Term | Definition | Confidence | Source |
|---|---|---|---|
| Storage bin | Addressable physical storage position | Verified | S-001 |
| Reserve / forward picking | Bulk storage and accessible stock for order retrieval | Verified | S-001, S-005 |
| PO | Buyer's order to a supplier | Verified | S-002 |
| ASN | Advance notice describing an expected shipment | Verified | S-002 |
| Receipt | Recording goods received; posting and registration may be distinct | Verified | S-002 |
| Quality hold | Restriction pending inspection or disposition | Verified | S-003 |
| Handling unit / license plate | Identifiable grouping of goods for handling; terminology varies by vendor | Verified | S-001, S-002 |
| Putaway | Movement of incoming goods to a storage destination | Verified | S-004 |
| Fixed / dynamic storage | Dedicated locations versus selection of suitable locations as needed | Verified | S-004 |
| Slotting | Planning product placement to support picking demand | Verified | S-005 |
| Cycle counting | Counting selected inventory and reconciling discrepancies | Verified | S-006 |
| FEFO | First expired, first out; earliest eligible expiry prioritized | Verified | S-012 |
| Projected / reserved capacity | Expected future space / space committed to planned work | Assumption | Exercise-derived model |
| On-hand / eligible / available | Recorded custody balance / usable under policy / uncommitted eligible balance (project working definitions) | Assumption | S-009, S-010 context |
| Reservation / allocation | Commit stock to demand / select specific source stock; vendor terminology varies | Verified | S-010 |
| FIFO | Prioritize earlier-received eligible stock | Assumption | Selection policy |
| Replenishment | Transfer reserve stock to a picking location | Verified | S-011 |
| Wave | Coordinated grouping and release of work | Verified | S-013 |
| Short pick | Assigned quantity cannot be found at the directed location | Verified | S-014 |
| Package | Identifiable container of goods prepared for shipment | Verified | S-015 |
| Shipment / load | Goods grouped for dispatch / transport grouping; exact cardinalities TBD | Assumption | S-016 context |

## 3. Operational workflows

### 3.1 Warehouse operations and readiness
- **Purpose:** Buffer supply against demand and consolidate, preserve and distribute goods. Classification axes overlap: ownership (including 3PL), service model (storage/distribution/fulfilment), environment, handling characteristics and automation. These are working classifications, not an exhaustive taxonomy.
- **Actors:** Receiving staff, inspectors, putaway operators, inventory controllers, pickers, packers, dispatch staff, supervisors and managers; one person may perform multiple roles.
- **Physical flow:** Receiving dock → inspection/staging → storage → picking → packing → outbound staging → dispatch. Restricted goods may branch to segregation; other processes may bypass stages. SAP describes functional storage structures [S-001].
- **Infrastructure:** Locations may be organized by warehouse, zone, aisle, bay, level and position (illustrative naming); racks, shelves, pallets, totes, forklifts, pallet jacks, carts and conveyors serve different purposes. Equipment suitability and worker training matter [S-007]. Packaging conversions must be product-specific (e.g. 12 each/case, 60 cases/pallet is hypothetical).
- **Planning:** Check eligible space, docks, staging, staffing, equipment and expected arrival. Future capacity from outbound movements is uncertain; actual space is freed by physical movement, not merely order creation. A planning reservation is a proposed control, not verified universal practice.
- **Exceptions:** Full freezer, unavailable qualified operator, blocked rack, staging congestion, delayed outbound. Stop or replan affected work, continue independent safe work where possible. Do not assume a waiting truck preserves cold conditions. Product-specific requirements and legal compliance require separate validation.
- **Manual operations:** Paper count sheets, location labels and spreadsheets; delayed updates create physical/recorded mismatches.
- **Software opportunities:** Location hierarchy, compatibility checks, resource readiness, occupancy and exception visibility. No approved scope yet.

### 3.2 Inbound
- **Trigger / actors:** Expected supplier delivery; procurement, supplier, driver, receiving staff, inspector, supervisor.
- **Planning:** PO records ordered quantity; ASN/load records anticipated shipment. Orders can be split across shipments, and loads may reference multiple order lines [S-002]. Appointment planning and space checks are potential operational controls.
- **Physical execution:** Identify delivery, unload safely, count by applicable packaging level, verify SKU and applicable batch/serial/expiry, inspect condition. Barcode identification alone does not establish quantity or condition.
- **Recording:** Distinguish ordered, announced, physically arrived, recorded, accepted and eligible quantities. Receipt registration/posting and quality release need not be simultaneous. Microsoft documents receiving and sampling-based inspection work [S-002, S-003].
- **Disposition:** Goods may pass, be held for investigation, or be rejected. Rejected goods remaining on site must still be physically accounted for; actual return/disposal is a separate event. Truck departure, quality release and PO closure are separate decisions; precise commercial authority is unresolved.
- **Exceptions:** Short/excess shipment, incorrect SKU, damaged or short shelf-life goods, missing identifiers, duplicate serials, no ASN, interrupted inspection. Record discrepancies independently and resolve under authorized policy.
- **Outputs:** Receipt and discrepancy evidence, goods eligible for putaway or restricted disposition, outstanding commercial reconciliation.
- **Exercise (hypothetical):** Shampoo PO/ASN 100, arrived 95, accepted 90; 5 missing and 5 leaking. Milk PO 200, ASN 150, arrived 160, 140 passed shelf-life check; +10 ASN variance is not PO overdelivery. Phones 20 arrived, 2 conflicting serials; potentially release other 18 only after checks and isolated-conflict determination. With authorization and stated assumptions, 248 accepted and 27 restricted of 275 physically arrived. Returning 25 rejected items leaves 250 physically present, including 2 held phones. Acceptance gap is not necessarily outstanding commercial PO balance.
- **Software opportunities:** Partial receiving, independent discrepancy records, quality restrictions, scan validation, serial-conflict workflow and traceable disposition.

### 3.3 Putaway and internal movements
- **Trigger / actors:** Goods awaiting storage or another authorized movement; supervisor and movement operator.
- **Eligibility:** Check location purpose, condition, capacity, compatibility and handling access before ranking preferences. SAP describes placement strategies; Microsoft describes quantity-based stocking limits [S-004, S-008]. Actual physical limits must be established for the facility.
- **Preference:** Fixed/dynamic or hybrid storage; consolidate existing compatible stock, minimize travel, preserve usable contiguous capacity, or position high-demand goods near accessible picking areas. Microsoft documents demand-based slotting and replenishment [S-005]. No strategy is universally optimal.
- **Execution:** Identify source goods, collect, transport, verify destination, place, confirm. Goods can be in transit; movement may be physically complete while confirmation fails. Internal transfers conserve quantity absent a separately recorded loss or gain. Splitting a handling unit changes its contents/location representation, not receipt quantity; retain identity and traceability.
- **Concurrency proposal:** Reserve source goods and destination capacity for assigned work; revalidate actual conditions and reconcile unfinished/cancelled work. Do not assume task cancellation reverses physical movement. Implementation mechanism deferred.
- **Exceptions:** Occupied destination, damaged rack, incorrect SKU/batch, interrupted transport, duplicate confirmation, unrecorded movement. Pause affected task, verify count and identity, protect location as appropriate, replan, investigate transactions, reconcile or authorize adjustment. Microsoft supports spot counts and discrepancy review [S-006].
- **Exercise (hypothetical):** 240 B002 shampoo bottles (20 cases of 12); P01 24 B001/60 capacity, R01 120 B002/240, R02 0/240, R03 blocked. Owner proposed 36 to P01, 204 to R02, two workers. Valid if batch mixing allowed. Alternative 36/120/84 consolidates R01 while preserving more contiguous free space in R02; both leave 156 total free. For demand 36, pick 24 earlier-expiring B001 and 12 B002 if eligible. Separate hypothetical R01 count 180 vs 120: investigate unrecorded transfers/receipts or wrong identity, not automatically +60 warehouse stock.
- **Software opportunities:** Directed tasks, capacity and source reservation, location validation, batch-aware movement, idempotent confirmations, reconciliation workflow.

### 3.4 Inventory, accuracy and replenishment
- **Identity:** SKU, warehouse/location, quantity and UOM, condition/status, applicable owner, batch, expiry, serial and handling unit. Not all attributes apply to every SKU. Multi-owner support is a scope decision; identical products belonging to different owners cannot be assumed interchangeable. Microsoft documents dimension-based inventory and reservation hierarchy [S-009, S-010].
- **Availability model (proposal):** Recorded on-hand covers registered custody in this teaching model, including restricted and fulfilment stock; physical count may differ. Eligible stock excludes restricted stock; new-order availability excludes existing commitments without double-subtracting picked/packed stock. Eligibility is order-specific (expiry, owner, condition etc.). Expected inbound is not physically pickable. A loss can leave commitments undercovered; expose the shortage rather than silently dropping reservations.
- **Commitment and execution:** Reservation commits a quantity; allocation selects source dimensions; picking physically moves it. These can be combined in a product. Preserve identity and commitments through internal movement, including transit, packing and staging. A movement changes locations but not custody total absent separate gain/loss. Record receipt, dispatch, adjustment, disposition and movement with audit history. Exact accounting boundary is a scope decision.
- **Concurrency and recovery (proposals):** Validate and commit reservations atomically; protect both source stock and destination capacity. Use stable logical operation identifiers and transactional duplicate protection. A lost response does not justify repeating physical work. If actual placement is uncertain, retain relevant protection and reconcile; a retry of confirmation is distinct from a new move. No database or event-sourcing architecture selected.
- **Selection:** FIFO by receipt sequence; FEFO by earliest expiry [S-012]. Filter eligible stock before sorting; minimum shelf-life reference date and tie-breaking remain decisions. Maintain batch/serial traceability through handling-unit splits, movements, packages and shipments; recall scenario illustrated blocking affected lots and tracing prior shipments, not a validated recall procedure.
- **Replenishment:** Min-max and demand-driven work [S-011]. Account for pending tasks, available source stock (including order-linked commitments), physical destination capacity and picking dependencies. Use confirmed freed space, not optimistic occupancy. Reserve-to-pick movement does not increase total stock. Manual directed replenishment may suffice initially.
- **Cycle counting:** Select locations/items, count, investigate variance and authorize correction [S-006]. Distinguish overlooked items, unconfirmed transfers, restricted stock and actual loss. Count reference must account for concurrent moves; targeted freezes or reconciliation are candidate controls. Do not automatically adjust the warehouse total for a location mismatch.
- **Exercise 04 (hypothetical):** P01 30 B001 + 20 B002, R01 100 B001, R02 150 B002, Q01 20 damaged B002. On-hand 320, eligible 300, available 260 after A reserves 40 B001. B requires 80 with >=10 days shelf life: B002 only; C requires 60 with >=3 days: B001 by FEFO (7 days left on Dec 13). After reservations: 180 committed, 120 available. Owner chose correct batches but conflated eligible and available and proposed only 50 replenishment. Correct sequence for B: replenish 50 B002, pick 70 B002, replenish 10, pick 10; P01 never exceeds 100, B001 stays 30. If R02 actual 140 and loss confirmed, B002 eligible 160, reserved 80, available 80 before picking. Continue independently verified work while investigating and revalidate all commitments. Two 40-unit replenishments compete for 50 free units: reserve 40 and at most 10 additional if partial work allowed; retain capacity protection across ambiguous confirmation.
- **Software opportunities:** Granular balances, reservation/allocation, inventory history, batch-aware picking, replenishment, count/reconciliation, recoverable task execution.

### 3.5 Outbound
- **Trigger and actors:** Authorized customer demand; manager releases work, pickers collect, packer verifies, dispatcher hands over. Sales order, outbound request, tasks, packages, shipment and load are distinct concepts; exact relationships depend on scope. SAP describes outbound document-driven picking, packing, staging and loading [S-016].
- **Release:** Consider eligibility, reservation, replenishment, priority/cutoff, workforce and downstream capacity. Waves coordinate work release [S-013]. Discrete picking processes one order, batch picking groups shared retrieval with sorting, cluster picking separates orders in totes, zone picking splits work by area; strategies can coexist. Discrete picking is a candidate baseline, not approved. No measured efficiency or deadline guarantees.
- **Execution:** Assign work, verify source location and applicable SKU/batch/serial/container, collect and confirm actual quantity, transfer to consolidation/packing. Scan identifies a thing, not proof of quantity/physical completion. Worker UI should focus on next action and exceptions; manager UI on planning and monitoring. Scanner hardware integration remains unvalidated.
- **Short picks:** Record actual collected quantity, unmet order demand and location variance separately. Investigate discrepancy and reallocate independently verified eligible stock without stealing other commitments. Microsoft supports alternate-location reallocation [S-014]; our exercise restricts direct picking to forward stock. Partial reservation, partial picking and partial shipment are separate policy decisions.
- **Packing/staging:** Verify contents and condition, assign identifiable packages, retain order/stock traceability, close authorized contents, stage for intended shipment [S-015, S-016]. Multiple packages may be needed. Staged goods remain in custody; validate package membership at loading and confirm actual handover before custody deduction in our teaching model. Goods-issue posting may differ by product.
- **Exceptions:** Wrong product/batch, damage, missing/extra contents, invalid label, wrong vehicle, missed cutoff, incomplete load. Hold affected goods, investigate, replan or use authorized partial shipment. Cancellation before work releases commitments; after pick/pack requires physical recovery and condition checks. Block cancelled package dispatch; unpack, reconcile and return to suitable storage before releasing stock. After dispatch use a distinct return workflow. Retry same logical dispatch confirmation, never repeat handover or deduct twice. Dashboard status checks cannot ensure correctness under concurrent requests.
- **Exercise 05 (hypothetical):** A requests 20 shampoo/10 toothpaste, B 30/5/10 soap, C 10/15/5. A/B cutoff 10 AM, C noon; two pickers, one packer. Candidate release A/B first, discrete picking; C stays reserved. After A picks 20 shampoo, P01 recorded 40, actual 20; B short 10, location variance 20. Investigate and replenish in parallel, protect C commitment. A cancelled after packing: block dispatch, verify and return 20 shampoo and 10 toothpaste to eligible locations. B handover response lost: replay same operation id, transactional duplicate prevention. Owner correctly calculated final on-hand/reserved/available after confirmed loss 20 shampoo and full B dispatch: shampoo 60/10/50, toothpaste 25/15/10, soap 5/5/0.
- **Software opportunities:** Controlled release, task ownership, scan-assisted execution, short-pick recovery, pack/ship verification, exception handling, auditability. Metrics (cycle time, fill rate, pick accuracy/productivity, on-time dispatch) require explicit definitions; no benchmarks assumed.

## 4. Business rules
All rows are candidate rules; `Assumption` means proposed or exercise-derived, not approved. `Verified` applies only to the underlying documented practice, not a commitment to implement. Requirement mapping pending for every row.

| ID | Rule | Confidence | Source | Used by requirement |
|---|---|---|---|---|
| DR-001 | Check product/location compatibility | Assumption | S-004, S-007 context | Pending |
| DR-002 | Distinguish physical and projected capacity | Assumption | Exercise 01 | Pending |
| DR-003 | Consider future inbound capacity reservations | Assumption | Exercise 01 | Pending |
| DR-004 | Replan projections on delay/cancellation | Assumption | Exercise 01 | Pending |
| DR-005 | Revalidate actual space at execution | Assumption | Exercise 01 | Pending |
| DR-006 | Readiness includes space, workers and equipment | Assumption | S-007 context | Pending |
| DR-007 | Distinguish ordered, expected, arrived and accepted | Assumption | S-002, S-003 context | Pending |
| DR-008 | Trace quantity and quality discrepancies independently | Assumption | S-002, S-003 context | Pending |
| DR-009 | Account for rejected goods until disposition | Assumption | Exercise 02 | Pending |
| DR-010 | Prevent premature release pending mandatory checks | Assumption | S-003 context | Pending |
| DR-011 | Resolve conflicting serial identifiers explicitly | Assumption | Exercise 02 | Pending |
| DR-012 | Do not automatically close PO on partial acceptance | Assumption | Exercise 02 | Pending |
| DR-013 | Distinguish truck departure, acceptance and PO closure | Assumption | Exercise 02 | Pending |
| DR-014 | Eligibility precedes preference ranking | Assumption | S-004, S-008 context | Pending |
| DR-015 | Preserve batch identity during mixed storage | Assumption | Exercise 03 | Pending |
| DR-016 | Expiry prioritization respects eligibility/accessibility | Assumption | Exercise 03 | Pending |
| DR-017 | Consider source and destination reservations | Assumption | Exercise 03 | Pending |
| DR-018 | Internal movement conserves quantity absent separate loss/gain | Assumption | Exercise 03 | Pending |
| DR-019 | Account for incomplete movements | Assumption | Exercise 03 | Pending |
| DR-020 | Investigate discrepancies before authorized correction | Assumption | S-006 context | Pending |
| DR-021 | Task cancellation is not physical reversal | Assumption | Exercise 03 | Pending |
| DR-022 | Preserve relevant inventory identity, location, ownership and status | Assumption | Exercise 04 | Pending |
| DR-023 | Distinguish on-hand, eligible, reserved and available quantities | Assumption | Exercise 04 | Pending |
| DR-024 | Prevent conflicting reservations against eligible stock | Assumption | Exercise 04 | Pending |
| DR-025 | Trace inventory changes to authorized business operations | Assumption | Exercise 04 | Pending |
| DR-026 | Repeated logical confirmation must not duplicate effects | Assumption | Exercise 04 | Pending |
| DR-027 | Apply selection strategies only to eligible inventory | Assumption | Exercise 04 | Pending |
| DR-028 | Replenishment accounts for source, destination and pending work | Assumption | Exercise 04 | Pending |
| DR-029 | Picking and replenishment may have execution dependencies | Assumption | Exercise 04 | Pending |
| DR-030 | Cycle counts account for concurrent physical movements | Assumption | Exercise 04 | Pending |
| DR-031 | Discrepancies trigger revalidation of affected commitments | Assumption | Exercise 04 | Pending |
| DR-032 | Post-execution cancellation requires reconciliation or compensation | Assumption | Exercise 04 | Pending |
| DR-033 | Release considers readiness and priority | Assumption | Exercise 05 | Pending |
| DR-034 | Picking preserves product, quantity, tracking and order identity | Assumption | Exercise 05 | Pending |
| DR-035 | Distinguish unmet demand from inventory discrepancy | Assumption | Exercise 05 | Pending |
| DR-036 | Reallocation respects other commitments | Assumption | Exercise 05 | Pending |
| DR-037 | Trace package contents to orders | Assumption | Exercise 05 | Pending |
| DR-038 | Partial shipment requires authorization policy | Assumption | Exercise 05 | Pending |
| DR-039 | Account for staged goods until custody handover | Assumption | Exercise 05 | Pending |
| DR-040 | Verify dispatch packages and prevent duplicate deduction | Assumption | Exercise 05 | Pending |
| DR-041 | Cancellation recovery depends on actual execution progress | Assumption | Exercise 05 | Pending |
| DR-042 | Prevent cancelled packages entering normal dispatch | Assumption | Exercise 05 | Pending |

## 5. Assumptions & open questions
| ID | Type | Statement | Owner | Status | Resolution |
|---|---|---|---|---|---|
| A-001 | Assumption | Fictional reference facility: 20,000 sq ft, 2,000 SKUs, 1,000 normal/3,000 peak orders per day, 40 workers; not benchmarks | Project owner | Open | Validate scope later |
| A-002 | Question | Which warehouse profiles and product restrictions are in scope? | Project owner | Open | Requirements discovery |
| A-003 | Question | Who owns PO/ASN, receipts, procurement approval and closure? | Project owner | Open | Integration boundaries |
| A-004 | Question | What inspection, shelf-life, overdelivery and rejection policies apply? | Project owner | Open | Requirements discovery |
| A-005 | Question | What capacity units, mixed-batch policy and reservation semantics are needed? | Project owner | Open | Requirements discovery |
| A-006 | Question | What inventory identity, status, availability and reconciliation rules apply? | Project owner | Open | Foundational requirements |
| A-007 | Question | What specialized storage and local safety rules apply? | Project owner | Open | Module 07; no compliance claims |
| A-008 | Question | How do offline confirmation and physical recovery work? | Project owner | Open | Module 09 and architecture |
| A-009 | Question | Fynd/Oracle workflow comparison and GS1 identification details | Project owner | Open | Later source review |
| A-010 | Question | Reservation granularity, shortage policy, partial shipment and custody posting boundary? | Project owner | Open | Foundational requirements |
| A-011 | Question | Pick strategy, task state transitions and packing/shipment cardinality? | Project owner | Open | Foundational requirements |

## 6. Authoritative sources
Sources below rechecked during consolidation; vendor documents establish product-specific practices, not universal standards. Access dates below identify the respective consolidation sessions.

| ID | Title / URL | Type | Reliability notes | Date accessed |
|---|---|---|---|---|
| S-001 | [SAP: Outlining Warehouse Structures](https://learning.sap.com/courses/processes-in-sap-s-4hana-ewm/outlining-warehouse-structures) | Vendor learning | EWM structures | 2026-12-12 |
| S-002 | [Microsoft: Warehouse handling of inbound loads](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/inbound-load-handling) | Vendor docs | Dynamics 365 inbound processes | 2026-12-12 |
| S-003 | [Microsoft: Quality management for warehouse processes](https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/quality-management-for-warehouses-processes) | Vendor docs | Sampling and quality work | 2026-12-12 |
| S-004 | [SAP: Applying Putaway Rules](https://learning.sap.com/courses/basic-customizing-in-sap-s-4hana-ewm/applying-putaway-rules) | Vendor learning | EWM placement strategies | 2026-12-12 |
| S-005 | [Microsoft: Warehouse slotting](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/warehouse-slotting) | Vendor docs | Demand-based placement | 2026-12-12 |
| S-006 | [Microsoft: Cycle counting](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/cycle-counting) | Vendor docs | Counts and discrepancy review | 2026-12-12 |
| S-007 | [OSHA: Warehousing hazards and solutions](https://www.osha.gov/warehousing/hazards-solutions) | Government guidance | US safety context; not Indian compliance | 2026-12-12 |
| S-008 | [Microsoft: Location stocking limits](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/location-stocking-limits) | Vendor docs | Quantity-based capacity limits | 2026-12-12 |
| S-009 | [Microsoft: Inventory on-hand](https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/inventory-on-hand-list) | Vendor documentation | Dimensions and balances | 2026-12-13 |
| S-010 | [Microsoft: Reservations](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/reservations-in-warehouse-management) | Vendor documentation | Reservation hierarchy | 2026-12-13 |
| S-011 | [Microsoft: Replenishment](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/replenishment) | Vendor documentation | Replenishment strategies | 2026-12-13 |
| S-012 | [Microsoft: FEFO](https://learn.microsoft.com/en-us/dynamics365/business-central/warehouse-picking-by-fefo) | Vendor documentation | Configured expiry selection | 2026-12-13 |
| S-013 | [Microsoft: Wave processing](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/wave-processing) | Vendor documentation | Work release | 2026-12-13 |
| S-014 | [Microsoft: Short picking](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/tasks/set-up-short-picking-item-reallocation) | Vendor documentation | Alternate stock | 2026-12-13 |
| S-015 | [Microsoft: Packing containers](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/packing-containers) | Vendor documentation | Pack verification | 2026-12-13 |
| S-016 | [SAP: Goods issue](https://learning.sap.com/courses/basic-customizing-in-sap-s-4hana-ewm/outlining-the-goods-issue-process-in-sap-ewm) | Vendor documentation | Outbound flow | 2026-12-13 |

No site observation, stakeholder interviews, regulatory compliance validation or implementation testing performed. Video resources were suggested; completion of viewing was not confirmed. Next: foundational product requirements; Modules 06–10 continue alongside development.
