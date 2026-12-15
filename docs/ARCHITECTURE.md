# Architecture — Milestone 04

Accepted by owner in conversation 2026-12-13, including review groups A–G. Integrated into the repository by DOC-004. Source baseline dcea84d62e611f157501e71f31b32fb2e745c57b (owner verified; both reviewers checked local HEAD, neither independently checked remote). D-013–027 and approved policy amendments govern this design. Implementation evidence is recorded in §7 and TEST_PLAN; acceptance status is in PROGRESS. FR-001–029, INV-01–16, NFR-001–006 and AT-01–24 unchanged in priority.

## 1. Stack and boundaries (D-013–018)
Node LTS (target 24, verify compatibility), strict TypeScript, Express (target 5), TypeORM + pg, explicit SQL migrations via TypeORM, PostgreSQL (pin local/test major to hosted supported major, PG15+ for null-safe uniqueness). pnpm workspaces, React/Vite, Tailwind/shadcn, React Router, TanStack Query, Zod shared contracts, REST JSON, DB-backed sessions/Argon2id. Vitest/Supertest, real PostgreSQL, Playwright, Docker Compose, GitHub Actions. Railway hosts Express serving compiled SPA on same HTTPS origin; Supabase managed PostgreSQL only. Local Docker PostgreSQL fallback. Familiar backend, fast delivery, SQL correctness and portability. No Redis, queues, microservices, event sourcing or required AI service.

```
apps/api/src/{modules,db,plugins,app.ts,server.ts}
apps/api/migrations/  apps/api/tests/
apps/web/src/{features,components,layouts,lib}
packages/contracts/  tests/e2e/  docs/  .github/workflows/
```
Modules auth, warehouse, catalog, inventory, inbound, tasks, outbound, exceptions, planning, intelligence, audit. Routes validate/map HTTP; services orchestrate; queries use scoped manager. Inventory alone owns physical balances, movements and commitment changes; task changes that affect claims coordinated through same transaction. No generic state patch. Manager desktop routes dashboard/setup/inbound/inventory/outbound/tasks/exceptions/planning/intelligence/audit; worker mobile own queue, guided execution, history. Keyboard-wedge/manual identifiers verified server-side; no camera/hardware claim. Query invalidation on successful mutation, polling/focus refresh; no optimistic stock writes.


**Browser additions after the architecture was accepted (no server change):** camera scanning decodes on the worker's phone with ZXing and only fills a scan field (D-045); a lazy-loaded 3D logical schematic of the floor plan uses three.js with React Three Fiber (D-046). Both are browser-only and send the same commands as typing.

## 2. Relational model (D-019–022)
All IDs UUID, timestamps timestamptz, expiry/date fields date transported as YYYY-MM-DD, nonnegative integer quantities (positive for commands), explicit FKs and warehouse scope validation. Use checked safe integer ranges, bigint/decimal strings for aggregates exceeding safe range; never blindly cast SUM to int. Numeric money exact; grams integer (aggregate with bigint). Deactivate master data, immutable balance identity, retain zero rows. Index FK lookups, codes, lot age/expiry, source commitments, active tasks by source/destination/assignment, demand dates, operation/audit references. Use explicit migrations and no synchronize or implicit cascades. All tables private schema wms.

| Table | Fields / relationships (in addition to id and appropriate timestamps) |
|---|---|
| warehouses | code unique, timezone IANA, currency INR default, lookback/horizon/near_expiry_days default 7, uplift_pct default 0, history_start_date nullable, productive_hours_per_day, available_workers, receiving/putaway/picking rates units/hr, packing rate orders/hr, hourly_labour_cost nullable |
| users | unique username, password_hash, active |
| user_sessions | user FK, unique token_hash, expiry, revoked_at |
| warehouse_memberships | unique warehouse/user, role MANAGER or WORKER, active |
| zones | warehouse FK, scoped unique code/name |
| locations | zone FK, scoped unique code, type RECEIVING/QC/STORAGE/PACKING/STAGING/QUARANTINE, active/blocked, unit_capacity and max_weight_g nullable, capabilities text[], optional x/y/z,width/height/depth, aisle/rack/level |
| skus | warehouse FK, unique code, name, batch_tracked, expiry_tracked, required_capabilities text[], unit_weight_g nullable, unit_cost numeric(18,4) nullable, active |
| sku_identifiers | SKU FK, unique identifier in warehouse (including no ambiguity with SKU code) |
| lots | immutable receipt layer: SKU FK, batch_code/expiry_date as applicable, received_at, inbound_line FK nullable, provenance exception FK nullable |
| inventory_balances | location, lot, condition, commitment nullable, quantity, version; UNIQUE NULLS NOT DISTINCT(location,lot,condition,commitment); identity immutable |
| inventory_movements | operation FK, lot, qty >0, type, source/destination balance FK nullable, business reference, cost snapshot nullable for loss; append-only |
| commitments | order_line, original source_balance, lot, q,s,f,d,h,r, replaces_commitment nullable, created_at; check q=s+f+d+h+r and all >=0 |
| inbound_orders | warehouse, code unique, expected_date, closed flag |
| inbound_lines | inbound order, SKU, expected, received, closed_short; received+closed_short<=expected |
| orders | warehouse, code unique, lifecycle, demand_date (local creation date), reserve_failed_reason, cancel_requested_at |
| order_lines | order, SKU, requested qty >0 |
| packages | unique order, unique package code, status, pack_seq, staging_location, unique nullable shipment_ref, dispatched_at |
| package_contents | package, pack_seq, commitment, lot, positive quantity; immutable snapshot per sequence/commitment/lot |
| tasks | warehouse, type, status, assignee, typed inbound_line/order/commitment/exception references as applicable, source_balance/destination/lot, planned/confirmed/closed_short, started_at, version; per-type validation; single-line movement tasks |
| exceptions | warehouse, type/status, related task/order/balance/location, observed identifiers/json, observed and remaining unidentified qty where applicable, arrival_at, resolution/provenance, resolved_by/at |
| operations | warehouse, actor, key, command, target, canonical request hash, HTTP status, result JSON, reason, time; unique warehouse/actor/key |
| audit_events | operation FK, entity type/id, action, before/after JSON; append-only |
| synthetic_demand | local date, SKU, units, synthetic order grouping identifier or equivalent distinct-order evidence; never operational orders |

Exact DDL names/constraint syntax may be refined without changing these contracts. Ledger must enforce source/destination same lot, positive quantity, not both null; internal movements pair both endpoints. Conditions PENDING_QC, ACCEPTED, QC_HOLD, REJECTED, DAMAGED, RESTRICTED. No separate receipt/QC/claim/shipment tables needed: operation and movement history plus receipt layers, tasks and package shipment identity cover P0. Avoid duplicate physical quantity in snapshots. Spatial metres: proposed technical convention x/y horizontal floor axes, z vertical; no structural engineering claim.

### Receipt layers and custody
One layer per actual receipt event/SKU/batch/expiry (including untracked goods); never merge different layers. Preserve layer on split/move. Require tracking metadata; reject conflicting expiry for same SKU/batch under lock. FIFO received_at then balance ID; FEFO expiry then received_at then balance ID. Unknown goods converted use original arrival time. For authorized positive adjustments use verified provenance/age if known; if age unknown, flag for owner before making eligible (no invented receipt age). (Resolved by the owner in [D-035](DECISIONS.md): an adjustment-origin layer with the actual discovery time and no invented age. Expiry-controlled goods without verified metadata stay restricted; eligible unknown-age layers sort after known-age layers. Blocked locations prohibit new putaway and new allocation.)
Commitment FK on balance identifies fulfilment custody, null does not imply eligibility. Eligible = ACCEPTED, active compatible STORAGE, no commitment, not expired (expiry <= local date ineligible), not frozen/restricted. F equals sum of physical balances associated with commitment, including ineligible picked custody. Report ineligible F separately, never count it as valid backing or duplicate deficit before recovery. Last verified location retained during uncertain work; no continuous transit tracking. Ledger and balances atomic, internal moves conserve physical units, external receipt/dispatch/adjustment/removal accounted once. Audit records commitment-only changes.

### Commitments
S storage-backed, F physical fulfilment custody, D deficit, H dispatched, R released. Q=S+F+D+H+R. For RESERVED/RELEASED order lines sum(S+F+D+H)=requested. Reserve all lines atomically including repeated SKU aggregate; insufficient stock commits OPEN hold reason with no new allocations. Pick S→F; dispatch F→H; loss S→D or F→D on exact affected physical commitment; cancel releases unstarted S and D→R; verified cancellation recovery F→R; expiry recovery F→D; replacement old D→R plus new S commitment linked to old, all in same tx (complete replacement plan or hold). No replacement before affected ineligible physical custody recovered. Preserve oldest reservations on loss (creation time then stable ID), consume free uncommitted first. Hold affected orders, invalidate unsupported tasks. Derived availability max(0, eligible qty − S − independent active source claims); do not subtract pick claims again. Report frozen/expired backing distinctly; no read-side mutation.

### Task-derived capacity and claims
Remaining = planned−confirmed−closed_short >=0. OPEN (assigned or unassigned), IN_PROGRESS, EXCEPTION retain relevant claims; COMPLETED/CANCELLED release. Single-line PUTAWAY sources accepted inbound, RECOVERY sources fulfilment/restricted; PICK uses commitment S, not independent source claim. No normal independent storage-to-storage source claims in P0. Independent tasks sharing source must not overclaim. At task creation and confirmation check source, lot/SKU, assignee, destination active/unblocked, required capabilities subset, homogeneous SKU including pending at empty storage, unit and weight limits. Effective occupancy = all physical (including unidentified) + valid pending incoming; weight = sum qty×current configured unit grams incl pending. Unknown relevant weight fails closed where limit configured. Confirmation consumes own claim exactly as actual occupancy increases. Partial confirmation retains remainder; explicit close-short or unstarted cancel releases remainder. No TTL. Limits apply wherever configured, homogeneous SKU rule for STORAGE. Full capacity blocks net additional consumption, not existing valid claim conversion; validate each limit separately. Physical violation records actual custody, restricts affected stock and blocks incoming until resolved. Weight/capacity/config edits under lock reject invalidation of stock or claims. Unknown weight utilization is unknown, not zero.
Actual loss never rejected merely because claims exist: invalidate/reduce unsupported unstarted claims, freeze started uncertain work and reconcile; frozen uncertain quantities are not executable backing, prevent new allocations from doubtful source. Keep uncertainty references and pending destination protection until physical resolution. Normal source claim + S <= physical; exception views must explicitly expose unsupported frozen quantities, never silently clamp them away.

## 3. Command/state contracts (D-022)
All physical execution requires explicit START by current assignee before movement; manager can self-assign, no bypass. Assignment/reassignment only OPEN, started work needs verified reconciliation. All commands enforce exact warehouse and typed references. State transitions below are exhaustive for ordinary operations.

| Command | Actor / preconditions | Atomic effects |
|---|---|---|
| create inbound | manager, valid active SKUs | expectation and lines, receipt tasks as assigned |
| receive | assigned started task, qty<=expected remaining, scanned identity | receipt layer, PENDING_QC balance, external receipt movement, counters/task |
| inspect | assigned started QC, actual pending/held qty | split condition to ACCEPTED/QC_HOLD/REJECTED; explicit hold release via inspection; retain stock |
| close inbound short | manager, no unresolved started receipt for affected remainder | closed_short counters, close; no physical change |
| create putaway | manager, accepted source, claims valid | OPEN movement task with source/dest |
| confirm putaway/recovery | assigned started task, verified identity/qty/dest | paired move, consume claims, progress; recovery updates F→D or R as applicable |
| rejected/unexpected removal | manager authorizes verified actual removal (assigned execution if task) | external removal movement or unidentified custody decrement, audit |
| create order | manager | OPEN order and lines |
| reserve/reallocate | manager; current eligible stock and complete plan; not cancelling | commitments; reserve OPEN→RESERVED or commit hold; reallocate deficit lineage, recreate required pick work when released |
| release | manager; RESERVED, full valid backing/no holds | RELEASED, discrete pick tasks |
| pick | assigned started task, RELEASED, valid backing/identity | S→F, move to designated packing location; partial actual may continue; short pick creates exception and freezes doubtful source |
| pack | assigned started task, full eligible F, no holds | verify exact order contents, one logical package, increment pack_seq, immutable content snapshot, PACKED; physical balances remain single source |
| stage | assigned started task, valid PACKED | move exact package-associated balances to staging, STAGED |
| dispatch | assigned started task, RELEASED, STAGED, complete current eligible contents/no hold/cancel | remove F balances, F→H, unique shipment ref, DISPATCHED package/order |
| adjust | manager, reason and expected balance version | real loss/gain, ledger, claim/commitment revalidation, snapshot loss cost; stale rejected |
| cancel | manager, not DISPATCHED | CANCELLING; stop normal execution, release only safe unstarted backing; retain started uncertain claims and F until reconciliation |
| resolve/reconcile | manager, observed identity/qty/location/outcome and reason | account actual movement/loss/no movement; update claims/task/commitments; never automatic reversal |

Inbound receipt progress derived from expected/received/closed_short, CLOSED explicit; QC and putaway progress independent. Outbound lifecycle OPEN, RESERVED, RELEASED, CANCELLING, CANCELLED, DISPATCHED. Derive picking/picked/packed/staged and held from quantities, package, reserve failure, expiry and exceptions. No separate manual hold. CANCELLED only when S,D,F zero and no active/uncertain tasks; H must be zero for ordinary cancellation. Package PACKED→STAGED→DISPATCHED; F changes invalidate current snapshot and set REPACK_REQUIRED; reverify all contents and physical packing location before new pack sequence; VOID after cancellation recovery. Package physical membership via commitment/order, actual location and verified snapshot; no duplicate inventory. Repack after expiry requires verified recovery of affected units, deficit replacement, repick, reverify. If goods remain at staging, verify movement to packing as part of recovery/repack, never change location based only on status.

Task OPEN→IN_PROGRESS via start; confirm positive actual <= remaining, repeat partial, COMPLETED when remaining=0; manager close-short only after verified remainder outcome; report exception→EXCEPTION (claims retained), manager resolve to IN_PROGRESS/COMPLETED/CANCELLED as appropriate. Cancel/reassign only OPEN or after reconciliation. For short pick retain S, hold order, freeze doubtful balance; FOUND creates replacement task for remainder, LOSS records adjustment then deficits/reallocation, cancel whole order via recovery. No partial shipment/cancel remainder shortcut.

### Physical races and unidentified stock
Cancellation vs start serialized: cancel first blocks start; start first requires stop acknowledgement and actual reconciliation before releasing backing. Late normal confirmation after cancellation rejected without effects, UI routes to reconciliation. Verified complete actual departure despite cancellation: manager actual-departure reconciliation, same shipment uniqueness and deduction guard as normal dispatch, F→H and DISPATCHED, audit unsuccessful cancellation; this records reality, never authorizes prohibited dispatch. If actual departure is incomplete/identity uncertain or cannot be represented by complete shipment, record physical exception and block normal execution; do not invent partial shipment terminal policy. Owner escalation required for that case; affected implementation must not silently make up outcome.
Unexpected not accepted: discrepancy only. Known unexpected accepted: restricted receipt layer separate from expected counters. Unidentified accepted: exception with quantity-bearing custody, location, arrival, remaining; count in occupancy and separately disclose in physical totals. Identification atomically decrements unknown remaining and creates restricted SKU balance/layer with provenance, linked conversion audit/movement (classified as conversion, not new external intake in combined totals). Verified removal decrements remaining with audit. Combined conservation tracks external unknown intake/removal and identification transfer separately, no double count. Unknown goods never eligible.

## 4. Transactions, idempotency, security (D-023–026)
READ COMMITTED; warehouse SELECT FOR UPDATE first before mutable preconditions/other locks; assert exists. All critical commands including master config, task assignment/start, membership/role revocation, exception/reconciliation, cancellation and adjustments use it. Only tx-scoped EntityManager; no global repositories inside transactions. Short transactions, no external calls. Set local lock timeout (target 5s, verify); map lock timeout/deadlock to retryable 503; rollback, no partial effects. Authenticate/schema validate first, recheck active user/membership under lock. Look up operation by warehouse/actor/key before current assignment/state. Existing operation: same active actor and warehouse access, compare command + target + canonical validated payload hash, return stored result without re-execution; different hash 409. New operation: authorize current assignment/role, validate, update domain/ledger/audit/result atomically. Committed hold is 200 with explicit outcome and stored result; unexpected failure rolls back. New logical attempt after hold uses new key. Audit and ledger append-only via runtime grants and enforcement; migration role separate; operations append-only. Every state-changing command records operation/actor/time/reference/reason as applicable. Reads one SQL statement or read-only repeatable-read snapshot; no mutation.

REST /api/v1, shared Zod DTOs, UUID Idempotency-Key for business commands; ISO timestamps/date strings, exact decimal strings. GET operations/:key returns own historical authorized result; absence not proof request failed. Client persists pending key + exact payload across reload, disable conflicting task actions, retry confirmation only, never physical repetition; no automatic mutation retry. Scans send actual entered codes (location/SKU identifier/batch/package as applicable), server resolves and compares, never trust client-derived IDs alone.
Routes: auth/login, logout, me; warehouses/zones/locations/skus/lots; inbound-orders create/read/close; orders create/read/reserve/release/reallocate/revalidate/cancel; tasks list/assign/start/confirm/report-exception/close-short/cancel; exceptions list/resolve/actual-departure; inventory/balances,movements,adjustments; planning/forecast,workforce; intelligence/recommendations,financials; audit; operations/:key. Physical confirmations use one handler path through tasks; no alternate bypass endpoints. Lists paginated/filterable. Error {error:{code,message,details?},requestId}; 400 validation,401 unauthenticated,403 forbidden/unassigned,404 missing,409 stale/state/identity/capacity/weight/expiry/idempotency conflicts,500 generic internal,503 retryable unavailable. Never expose secrets or SQL errors.

Manager setup, orders, assignment, exception resolution, adjustment, cancellation, full read/audit/planning; worker only own tasks/task-relevant read/report; both only execute own assigned started tasks. DB session random token, hash at rest, Argon2id password, expiration/revocation, generic login errors/rate limit. HttpOnly SameSite=Lax cookie, Secure on HTTPS production, correct trusted proxy configuration (only actual hosting proxy), enforce same-origin CSRF protection on mutations (validate Origin or explicit CSRF token; reject foreign origins; document non-browser test client behaviour), no permissive CORS. Supabase private wms schema, no Data API exposure, revoke anon/authenticated/PUBLIC grants, least-privilege runtime separate migration role, no browser DB credentials. Verify TLS and unauthorized Data API access in hosted smoke test.

## 5. Planning, financials, spatial (D-027)
Warehouse local business date via injected clock captured after lock for mutations; expiry lazy revalidation on reserve/reallocate/release/pick start/confirm/pack/stage/dispatch and explicit manager revalidate; convert expired S→D, hold; expired F remains physical ineligible custody pending recovery. GET shows computed expired backing, no writes. Dates parsed as strings including raw pg (verify OID 1082); test UTC/IST. 
Demand = noncancelled historical order units by local creation date, 7 completed days default; contiguous known coverage from history_start_date, known zeros included, covered days denominator, partial labelled low-confidence, none unavailable. Synthetic demand separate labelled and grouped for distinct order counts; no double counting real orders. Forecast ceil(units/covered_days×horizon×(1+uplift_pct/100)). Forecast additional future demand; shortage max(0, forecast + existing unbacked backlog − available), no speculative inbound. Count invalid/expired backing as unbacked for planning without duplicate physical stock. Packing forecast = ceil(total forecast units / historical average units per distinct order across SKUs), unavailable if no evidence. Receiving workload remaining expected due/overdue by horizon end; putaway accepted awaiting placement plus applicable expected inbound units once; picking remaining existing order demand not validly picked plus additional forecast; packing distinct existing unpacked/repack orders plus forecast orders. Rates positive finite units/hr or orders/hr; unavailable missing rate/coverage, disclose partial outputs. Hours=sum workload/rate; workers=ceil(hours/(productive_hours_per_day×planning_days)), common window assumes each worker works every day; gap=max(0,required−available_workers). No schedule optimization. 
Money numeric(18,4) cost/rates, decimal arithmetic, round displayed INR totals to 2 decimals (explicit rounding convention in tests), no FX. Unknown cost/rate not zero: known subtotal and unknown quantity/estimate unavailable; loss snapshot cost at event, current physical/available/damaged/near-expiry values current cost. Near expiry today<expiry<=today+horizon, default 7 days; expired separate. Subsets overlap, not additive. Recommendations read-only: shortage>0, near expiry, expired qty>0, worker gap>0, effective utilization >=85%, full >=100%, violation >100%, deficit>0, unresolved discrepancy; include evidence, severity, entity, authorized action link, calculation timestamp. No mutation. Spatial optional coordinates/dimensions in metres, no effect on inventory. P1 viewer read APIs; simulated actor same commands/permissions; assistant authorized grounded read-only queries; no mandatory new infrastructure.

## 6. Validation and delivery
See IMPLEMENTATION_PLAN and TEST_PLAN additions. Real PG integration tests with isolated DB, serial test groups and truncate/reseed between tests (not per-test rollback for concurrency); use separate connections and barriers, test both lock orders. Invariant oracle after mutations: nonnegative balances, Q equation, active source backing <= stock except explicitly frozen nonexecutable uncertainty, F=sum custody, order-line equation, ledger projection equals balances, effective capacity/weight within limits except explicit physical violation, unidentified conservation, unique shipment and operation. Assert no duplicate ledger/audit effects; test append-only grants, read-only queries, auth revocation race, date boundaries. All AT-01–24 P0. No tests executed yet.
Commands target pnpm install --frozen-lockfile, docker compose up -d db, pnpm db:migrate, pnpm db:seed, pnpm dev, pnpm lint/typecheck/test/test:integration/test:e2e/build. Pin versions/lockfile, env placeholders only, demo passwords via env, seed operational inventory through commands; reset demo via controlled CLI not public endpoint. Railway health/login/migrations via verified TLS and Supabase direct/session pooler as supported, no assumption of network compatibility or pricing. Early smoke test; if credentials absent report blocked and retain local fallback. Deployment is proposed configuration, not live evidence. P1 after validated P0 only. High schedule risk; no P0 scope reduction authorized.

## 7. Implemented contracts
Records how slices implement this design; it does not change §1–§6. INV-CORE (D-034, provisionally accepted 2026-12-14; owner policies D-035): schema, database guarantees, inventory primitives, commitment/claim/eligibility semantics, shared DTOs, invariant oracle, extension points and parallel-work ownership are in [INV_CORE_CONTRACTS.md](INV_CORE_CONTRACTS.md).

INBOUND implements the approved receipt/QC/putaway and generic task paths without changing frozen inventory primitives. API, claim/freeze reconciliation, interface recovery and validation limits: [INBOUND_CONTRACTS.md](INBOUND_CONTRACTS.md). No new architecture decision.

OUTBOUND + RECOVERY implements release, assigned pick/pack/stage/dispatch, cancellation stop acknowledgement, verified physical recovery/repack and actual-departure reconciliation through the existing kernel/task path. Storage, API, invariants and validation limits: [OUTBOUND_RECOVERY_HANDOFF.md](OUTBOUND_RECOVERY_HANDOFF.md). D-036 records the pre-existing abnormal-departure policy gap; no frozen semantics changed.

PLAN-INTEL implements §5 through `modules/planning`, shared planning contracts and the manager Intelligence & planning page. Migration `1797724800000` adds settings/version/coverage and immutable synthetic evidence batches; manager changes use the existing warehouse-locked, idempotent audited kernel. The report and all planning/intelligence GET aliases share one READ ONLY REPEATABLE READ snapshot, consume frozen eligibility/load SQL and never revalidate or mutate operational state. Rational bigint calculations preserve decimal inputs and staffing ceilings; HALF UP formatting occurs only at presentation (four decimals for hours/subtotals, two for displayed money). Synthetic and real evidence are selected separately. Missing coverage/rates/costs remain explicit. API, evidence and limits: [PLAN_INTEL_HANDOFF.md](PLAN_INTEL_HANDOFF.md). No new policy/architecture decision; D-036's existing block is preserved.

FINAL-ACCEPTANCE adds no migration and no policy. `modules/audit` implements the manager-only `GET /audit` route of §4 as a paginated read snapshot. Managers can cancel unstarted PACK, STAGE, DISPATCH and RECOVERY tasks as §3 allows; unstarted picks end only through their order. A loss completes a cancellation when no custody, work or open exception remains. The web client shows `HELD` outcomes separately from applied ones and cancels in-flight list reads before refreshing. Demo scripts (`apps/api/scripts`) work through the public API, except the guarded reset of a local `*_demo` database. Image and hosting: [D-037](DECISIONS.md) (proposed), [DEPLOYMENT.md](DEPLOYMENT.md). Evidence: [FINAL_ACCEPTANCE_REMEDIATION.md](FINAL_ACCEPTANCE_REMEDIATION.md).

FRV remediation (author-validated checkpoint, not independent acceptance) implements §4's order pagination using the existing limit/offset/page convention, recorded-hold/lifecycle/literal-code filters and the existing read snapshot. Local demo initialization validates paired targets and connected identities before reset/seed; keep verifies without mutation. No policy, frozen-inventory or transaction-kernel change. Exact API/frontend integration obligations and review requirements: [FINAL_REVIEW_REMEDIATION_HANDOFF](FINAL_REVIEW_REMEDIATION_HANDOFF.md). Independently reviewed, and integrated into the manager order list, in [RELEASE_INTEGRATION_HANDOFF](RELEASE_INTEGRATION_HANDOFF.md).

**UX-03** (D-046, web only):
- **Control tower:** the zone cards keep units per zone apart from utilization per location.
- **Floor plan:** offers 2D (default), 3D and table views, which share one URL state.
- **Floor-plan modules** in `features/floor-plan`:
  - `view-modes.ts`: business state to fill.
  - `spatial/layout3d.ts`: a pure, deterministic logical layout.
  - `spatial/palette.ts`: fill to colour.
  - `spatial/SpatialView.tsx` and `spatial/WarehouseScene.tsx`: lazy three.js and React Three Fiber rendering, with the WebGL, start-failure and context-loss fallbacks.
- **Data:** the 3D view reads the same APIs as the 2D plan and adds no calculation of its own. It is a schematic and ignores stored coordinates.

**Experimental: dedicated replenishment** (`claude/replenishment`, D-050–D-054 proposed; **not part of the assessment submission**):
- **Module** `apps/api/src/modules/replenishment`:
  - `replenishment.config.ts`: strategy, storage role and policy commands.
  - `replenishment.planner.ts`: deterministic evaluation; `applyPlan` and `autoPlan` create tasks.
  - `replenishment.execution.ts`: confirm handler, source recheck, post-confirmation hook, waiting-order reservation, executability.
  - `replenishment.allocation.ts`: pick-face-only allocatable stock and the hold reason.
  - `replenishment.routes.ts`: manager API.
  - Contracts in `packages/contracts/src/replenishment.ts`; migration `1797897600000`.
- **Reuse:** every command runs through the existing kernel (warehouse lock, idempotency, audit). Tasks are ordinary `wms.tasks` rows with the existing claim semantics. Movements go through `moveStock`, placement through `assertPlacement`, sources through `eligibleStock` in allocation order. No inventory-kernel, commitment or ledger change.
- **Integration points with existing modules:**
  - order allocation reads `allocatableStock` and plans on hold or reservation;
  - `task.start` rechecks a replenishment source;
  - `task.confirm` calls `afterTaskConfirmation`;
  - `app.ts` registers the confirm handler;
  - the catalog refuses retyping a pick face.
  
  Each is a no-op in a DIRECT warehouse beyond one settings read.
- **Web:** `features/replenishment` (manager page) reuses `TaskTable`/`TaskActions`; the worker screen is the existing `TaskWork`.
- **Contract and integration details:** [REPLENISHMENT_HANDOFF](REPLENISHMENT_HANDOFF.md).

## AUTO-01/02 experimental assignment

Owner-authorized extension, separate from the frozen assessment. `modules/auto-assignment` owns configuration, availability, read-only executable checks, ranking and allocation. It invokes the existing `assignTaskCommand.execute` inside the existing transaction; the optional kernel after-execute callback is composed in `app.ts`, runs before operation persistence and never runs on replay. Every mutation still locks warehouse → actor; candidate user rows are protected against concurrent deactivation. Manager overrides skip the callback. See D-048 and [handoff](AUTO_ASSIGNMENT_HANDOFF.md).

## INT-01 operational automation (integration of the two extensions)

`feature/operational-automation` only; D-056 proposed, D-055 records the owner's directions.
- **Wiring:** the REPLENISHMENT entry of the assignment engine's provider map is `replenishmentExecutionReason` (`modules/replenishment/replenishment.execution.ts`), registered in `modules/auto-assignment/assignment.service.ts`.
- **Order inside one command transaction:**
  1. The handler runs: for example `replenishment.plan`, `order.reserve`, `order.release`, or `task.confirm` with its replenishment hooks (automatic planning, waiting-order reservation).
  2. The assignment pass (`afterExecute`) runs.
  3. The operation row is stored.

  Replay returns the stored result and runs neither step 1 nor step 2.
- **The integration itself adds** no tables, locks or background processes. Both features keep their own switches: assignment mode and picking strategy, defaulting to MANUAL and DIRECT.
- Details: [OPERATIONAL_AUTOMATION_HANDOFF](OPERATIONAL_AUTOMATION_HANDOFF.md).
