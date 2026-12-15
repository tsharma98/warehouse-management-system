# Replenishment handoff (experimental extension)

> **Not part of the assessment submission.** Branch `claude/replenishment`, worktree `wms-replenishment`, built from the frozen tag `v1.0.0-assessment` (`f4fbd7d`). The submission, its tag, the hosted application and its database are unchanged. Nothing here is merged or deployed.

Owner: Claude Code (REP-01 to REP-05). Automatic task assignment (AUTO-01/02) belongs to Codex on `codex/auto-assignment`; this branch does not implement it and does not assume it exists. Replenishment works with the existing manual assignment.

## 1. Shared contract changes

| Area | Change | Where |
|---|---|---|
| Migration | `Replenishment1797897600000` (block after PlanIntel; Codex's `AutoAssignment1797811200001` sorts first, no dependency either way) | `apps/api/migrations/1797897600000-Replenishment.ts`, one line in `migrations/index.ts` |
| Warehouse | `picking_strategy` `DIRECT` (default) / `DEDICATED`; `replenishment_version` | `wms.warehouses` |
| Location | `forward_pick boolean default false`, only on STORAGE (`locations_forward_pick_ck`) | `wms.locations` |
| Policies | new table `wms.replenishment_policies`, runtime SELECT/INSERT/UPDATE | migration |
| Task type | `REPLENISHMENT` added to `tasks_type_ck`; columns `replenishment_policy_id`, `replenishment_trigger`, `replenishment_basis` with a shape CHECK | `wms.tasks` |
| Movement type | `REPLENISHMENT` (internal move) added to `inventory_movements_type_ck` and `INTERNAL_MOVEMENTS` | migration, `contracts/inventory.ts` |
| Contracts | `taskTypeSchema` + `REPLENISHMENT`; `taskSchema.replenishment` (optional); `confirmReplenishmentSchema` in the confirm union; new `contracts/replenishment.ts` | `packages/contracts` |
| Catalog | a forward-pick location cannot change type (409 `IN_USE`) | `catalog.commands.ts`, 7 lines |
| Orders | allocation reads `allocatableStock` (pick faces only for dedicated SKUs); hold reason `Waiting for replenishment: …`; `autoPlan` after a held or applied reservation (no-op under DIRECT) | `orders.service.ts`, ~10 lines |
| Tasks | `task.start` rechecks a REPLENISHMENT source; `task.confirm` calls `afterTaskConfirmation` after the existing outbound hook (no-op unless DEDICATED and a PICK/REPLENISHMENT of a dedicated SKU) | `task.commands.ts`, 4 lines |
| App | `replenishmentConfirmHandlers` spread into the confirm handler map | `app.ts`, 2 lines |

Decision numbers D-050 to D-054 are used here; Codex records D-048 (and may use D-049). Reconcile numbering at integration.

## 2. Integration requirements for automatic assignment (AUTO-01)

- **Task type:** `REPLENISHMENT`, single-line move: `source_balance_id` (reserve balance), `lot_id`, `sku_id`, `destination_location_id` (pick face), `planned`. No order, no commitment.
- **Lifecycle:** the generic one (`task.assign`, `task.start`, `task.confirm`, `task.report-exception`, `task.close-short`, `task.cancel`). Assignment is allowed only while OPEN, as for every task.
- **Eligibility information (explicit, no inventory logic needed):** required capabilities = the SKU's `required_capabilities`; zones = the source location's zone and the destination's zone; permission = any active member (no qualification is recorded in the application, so none is invented).
- **Executability provider:** `replenishmentExecutability(db, warehouseId, taskId, businessDate)` in `modules/replenishment/replenishment.execution.ts` returns `{ executable, reasons }`. `replenishmentExecutionReason(ctx, task)` returns the same check in the shape of Codex's `ExecutableProvider` (`codex/auto-assignment` `eligibility.ts`): it is read-only, returns null when the task is executable, and otherwise a manager-readable reason. It is typed structurally, so neither branch imports the other. At integration: `createAssignmentEngine({ providers: { ...executableProviders, REPLENISHMENT: replenishmentExecutionReason } })` in `assignment.service.ts`. No `WorkerEligibility` predicate is needed, because no qualification data exists. Unknown types keep failing closed.
- **Creation points** (for an "executable task created" trigger): every REPLENISHMENT task is inserted by `applyPlan` in `replenishment.planner.ts`. It is reached from the manager command `replenishment.plan` and from `autoPlan`, which runs inside order reservation (held: `ORDER_HELD`; applied: `ORDER_RESERVED`), PICK confirmation (`PICK_CONFIRMED`) and REPLENISHMENT confirmation (`REPLENISHMENT_CONFIRMED`). Tasks are created OPEN and unassigned, and each creation is audited `task.create` with its cause. If AUTO-01 adds a command-runner after-execute hook, it sees these tasks after the triggering command commits.
- **Workers and workloads:** nothing replenishment-specific. The demo fixture provides two workers with different open work (§4).

## 3. Status by increment

See the sections below as each increment lands.

### REP-01 — Dedicated picking configuration
Strategy, storage role and policies with validation (D-050, D-051). API: `GET /replenishment/settings|locations|policies`, `POST /replenishment/settings`, `POST /replenishment/locations/:id/role`, `POST /replenishment/policies`, `POST /replenishment/policies/:id`. Manager only; idempotent, versioned and audited.

### REP-02 — Replenishment planning
Deterministic planner `evaluatePlan` / `applyPlan` (D-052). One evaluation serves the read-only preview (`GET /replenishment/plan`, `GET /replenishment` overview) and the manager command (`POST /replenishment/plan`, DEDICATED only). Level = pick-face available + incoming; MIN_MAX when level < min (toward max); DEMAND when OPEN-order demand + deficits exceed pick-face available + incoming; one need per policy when both apply; bounded by room (max, capacity, weight, net of all stock and pending incoming); sources = eligible reserve balances in FEFO/FIFO order; shortages reported, never planned. Tasks are OPEN and unassigned, with the planning evidence in `replenishment_basis`. Planning creates claims only.

### REP-03 — Worker execution
REPLENISHMENT joins the existing task lifecycle through one registered confirm handler (`replenishmentConfirmHandlers` in `replenishment.execution.ts`, spread into the `app.ts` handler map) and one line in `task.start` that rechecks the reserve source (`requireReplenishmentSource`). No other change to the task module.
- **Start** (assignee only): the source must still be ACCEPTED, uncommitted, the task's lot, on STORAGE, and not expired, frozen, blocked, inactive or missing metadata (409 `INELIGIBLE_STOCK`); the destination must be active and unblocked (409 `LOCATION_UNAVAILABLE`, existing check).
- **Confirm** (assignee, IN_PROGRESS): scans of the source location, SKU (code or barcode), batch and destination, all before any write (409 `IDENTITY_MISMATCH`); quantity at most the remainder (409 `QUANTITY_EXCEEDS_REMAINING`); the pick face is rechecked in CONFIRM mode. Each confirmation is one `REPLENISHMENT` movement of the same lot to an ACCEPTED, uncommitted pick-face balance. Partial confirmations are allowed.
- **Exception, close short, cancel:** unchanged generic behaviour. A reported discrepancy freezes the reserve layer until resolved; close short releases the remainder; cancel is OPEN-only and releases the claims. Planning can then create new work.
- **Executability:** `replenishmentExecutability` returns reasons `TASK_<status>`, `DESTINATION_INACTIVE|BLOCKED`, `SOURCE_MISSING|EXPIRED|FROZEN|LOCATION_BLOCKED|LOCATION_INACTIVE|MISSING_METADATA|SHORT`.

### REP-04 — Outbound dependencies
Dedicated picking (D-053), active only in a DEDICATED warehouse and only for SKUs with an enabled policy; DIRECT warehouses and other SKUs allocate exactly as before.
- **Allocation:** new reservations (and reallocations) of a dedicated SKU take only eligible stock at forward-pick locations, FEFO/FIFO unchanged, whole order or nothing (unchanged). Commitments made before the switch to DEDICATED are kept.
- **Waiting:** a reservation that does not fit is HELD with `Waiting for replenishment: <SKU> needs <n> at its pick faces; <m> available there.`, and the SKU is planned at once (`ORDER_HELD`, demand trigger). The order stays OPEN with no commitments, so no pick task exists yet: picking can never start against stock that has not arrived.
- **Arrival:** each REPLENISHMENT confirmation re-reserves waiting OPEN orders of that SKU in the worker's transaction, strictly FIFO for the SKU (the first order above the pick-face stock stops the queue), passing over an order larger than all pick-face maxima together (flagged `exceedsPickFaceCapacity`, needs a manager) and an order held by another SKU. Audit `order.reserve-after-replenishment` (`automatic: true`). Release stays an explicit manager command (FR-008).
- **Re-planning:** after an applied reservation (`ORDER_RESERVED`, the face's free stock fell) and after a PICK confirmation (`PICK_CONFIRMED`, room freed). Incoming work counts toward the level, so no duplicates.
- **No cycles:** replenishment tasks never depend on orders; an order depends only on stock. Cancelling a waiting order needs nothing special (no commitments); its replenishment still completes into free pick-face stock.

### REP-05 — Manager and worker interface
`/manager/replenishment` (Operations → Replenishment), built only from existing components (PageHeader, Panel, Stat, Table, Badge, CommandDialog) and marked Experimental: strategy switch, live plan per pick face with its explanation, "Create planned work", replenishment tasks in the existing `TaskTable` (assign, cancel, close short), orders waiting for replenishment, policy add/edit, storage roles. Every figure comes from `GET /replenishment`; nothing is estimated. The worker task screen is the existing one, with one added fact "Why" (the trigger). The control tower, floor plan and 3D view are unchanged. Shared web files: `ManagerShell.tsx` (1 route), `navigation.ts` (1 item), `TaskWork.tsx` (1 fact).

## 4. Demonstration (isolated, local only)

The fixture is added next to the assessment demo, in this worktree's own disposable `*_demo` database (container `wms-replenishment-db-1`, port `55541`). It never touches the hosted application, its database or the assessment tag.

```bash
export PATH=~/.nvm/versions/node/v24.24.0/bin:$PATH   # Node 24
docker compose -p wms-replenishment up -d db
pnpm build
pnpm demo                    # terminal 1: resets wms_demo, seeds, fills the assessment demo, serves on DEMO_PORT (33821)
pnpm demo:replenishment      # terminal 2: adds the RPL fixture (refuses to run twice)
```

The fixture contains:
- Zone `RPL`: dock `RPL-RCV`, reserve `RPL-RES-1` and `RPL-RES-2`, pick faces `RPL-PF-1` (RPL-RICE, min 20, max 60) and `RPL-PF-2` (RPL-OIL, min 10, max 40), `RPL-PACK` and `RPL-STAGE` (added in INT-01).
- RPL-RICE: 200 units in reserve and 15 on its pick face (low stock).
- RPL-OIL: 120 units in reserve and none on its pick face.
- Two workers with different workloads: `worker` has an open putaway; `worker-2` has none. Both use `SEED_WORKER_PASSWORD`.
- Order `RPL-O-1` (10) is reserved from the pick face. That lowers the face below its minimum, so a 45-unit refill task (`RPL-RES-1 → RPL-PF-1`, MIN_MAX) is planned automatically.
- Order `RPL-O-2` (40) waits: "Waiting for replenishment: RPL-RICE needs 40 at its pick faces; 5 available there."

Walkthrough (about 5 minutes; tested by `tests/e2e/replenishment.spec.ts` on its own data):
1. Manager, **Operations → Replenishment**. Show these, which match what the fixture prints:
   - the four counts;
   - the live plan: RPL-PF-1 covered by 45 incoming; RPL-PF-2 "Work to create, 40 of 40 from RPL-RES-2" with its explanation;
   - the refill task;
   - RPL-O-2 under "Orders waiting for replenishment".
2. **Create planned work.** One oil task is created. Running it again creates nothing, because incoming work counts toward the level.
3. Assign the rice task to `worker-2`, who has the lighter load. Until AUTO-01 is integrated, assignment is manual.
4. Phone, as `worker-2`: open the task. It shows From/To and "Why: Below minimum". Start, scan `RPL-RES-1`, `RPL-RICE`, `RPL-PF-1`, quantity 45, then Confirm. A wrong scan is refused and nothing is written.
5. Manager, Refresh: RPL-O-2 has left the waiting list. **Orders → RPL-O-2** is Reserved, backed from `RPL-PF-1`. Release it: the pick task's source is the pick face.
6. **Audit trail**: `task.create` (planning, with its cause), `task.assign`, `task.start`, `task.confirm`, and `order.reserve-after-replenishment` (automatic, by `worker-2`).
7. Optional: **Switch to direct picking** shows the assessment behaviour again. Policies are kept but inactive.

Verified on 2026-12-16: `pnpm demo` + `pnpm demo:replenishment` produced exactly the state above, and the assessment's own `pnpm demo:walkthrough` still passed in full on the same database with dedicated picking enabled.

## 5. Validation (actual results)

See [TEST_PLAN](TEST_PLAN.md) §8 "REPLENISHMENT". Summary:
- **Integration:** 26 files and 370 tests (the baseline's 336 plus 34 new). Replenishment suites: 9 config, 12 planning, 8 execution, 6 outbound.
- **Browser:** the full suite passes 78/78 on a fresh `wms_e2e` (76 existing + 2 new). Two earlier runs failed: one on a race in the new spec, which is fixed, and one on a reused database. Both are recorded in TEST_PLAN.
- **Static checks:** unit tests, lint, typecheck and build pass.
- **CI:**
  - Green on `f46785f`, `5bbfa1a` and `9574692`.
  - `6f6590c` failed in the browser step only, most likely on the page-load race fixed in `9574692`.
  - Details: TEST_PLAN.

## 6. Limitations and open questions for the owner

- **Decisions to accept or reject:** D-050 to D-054 are Proposed. D-053 in particular: automatic reservation in the worker's transaction, and release staying manual.
- **Oversized lines:** a single order line larger than all the SKU's pick-face maxima can never be reserved whole under dedicated picking. It is flagged on the page; the manager must raise the maximum, add a pick face or disable the policy, which returns the SKU to direct picking.
- **Strategy switch:** switching to dedicated picking does not move existing reservations. Their picks still come from reserve.
- **SQL CHECK violations:** these are not mapped to API errors (pre-existing behaviour, surfacing as 500). The one reachable case, retyping a pick face, is guarded in the catalog.
- **Decision numbers:** D-050 to D-054 and journal entry J-049 may need renumbering when merged with Codex's branch.
- **Not done:** independent review, merge and deployment. **Hosted staging was not migrated** and must not be without the owner's decision.
