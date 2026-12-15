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
- **Executability provider:** `replenishmentExecutability(db, warehouseId, taskId, businessDate)` in `modules/replenishment/replenishment.execution.ts` (added in REP-03) returns `{ executable, reasons }`. Unknown types should keep failing closed.
- **Creation points** (for an "executable task created" trigger): every REPLENISHMENT task is inserted by `applyPlan` in `replenishment.planner.ts` (added in REP-02), from the manager plan command or from automatic planning inside order reservation, pick confirmation and replenishment confirmation. Tasks are created OPEN and unassigned.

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
