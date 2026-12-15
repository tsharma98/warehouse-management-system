# Operational automation — corrected candidate (INT-02)

**Current delivery:** `codex/operational-automation-final`, from exact integrated `04096ea8da44045f7a10c528de84c425d2fdaf87`. All four independent review findings corrected and locally validated. Application code freeze `f2d5ff8042d9adcaf881f7ec0a319962ea955168`; final publication SHA/CI in the delivery report. [INT-02 acceptance/evidence](reviews/INT02_ACCEPTANCE_CODEX.md), [release/rollback checklist](INT02_RELEASE_CHECKLIST.md). No merge/deployment/hosted change. Proposed design details remain Proposed. The INT-01 record below is historical; the INT-02 section supersedes its environment and compatibility caveats.

## Historical integration record (INT-01)

**Status:** integrated and author-validated on `feature/operational-automation`. **Not part of the assessment submission** (`v1.0.0-assessment`, `assessment/final`), not merged into `main`, not deployed. Hosted data and the Railway deployment are untouched. Independent review pending. Proposed decisions need the owner's approval (§8).

## 1. What was integrated

| Input | Commit | Owner |
|---|---|---|
| Frozen baseline `v1.0.0-assessment` | `f4fbd7dbb1d1a894cc460689d0a01ddf5e29d854` | — |
| Dedicated picking and replenishment REP-01–05 (`claude/replenishment`) | `d1144a0` | Claude Code ([handoff](REPLENISHMENT_HANDOFF.md)) |
| Automatic assignment AUTO-01/02 (`codex/auto-assignment`) | `cbae9b2a0786f217a6a61c58f6ca459a26e3d894` | Codex ([handoff](AUTO_ASSIGNMENT_HANDOFF.md)) |

Branch `feature/operational-automation` from the baseline. Both branches were merged with `--no-ff`, which keeps every commit of both: first replenishment (`950d65e`, no conflicts), then automatic assignment (`4a52e59`, eight conflicts). The INT-01 commits follow. Both implementation branches, `assessment/final`, the tag, `claude/visual-wms` and the Railway deployment are unchanged.

## 2. Conflict resolutions

| File | Resolution |
|---|---|
| `apps/api/migrations/index.ts` | `AutoAssignment1797811200001` before `Replenishment1797897600000`, in timestamp order. The two touch different columns and tables and have no data dependency, so either order is valid; timestamp order is what TypeORM expects. |
| `packages/contracts/src/index.ts` | Both `auto-assignment.js` and `replenishment.js` are exported. |
| `apps/api/src/app.ts` | Both routers are mounted. The command runner takes Codex's `afterExecute: assignmentEngine.afterExecute`. The tasks router keeps the inbound, outbound and replenishment confirm handlers. |
| `apps/api/src/modules/auto-assignment/assignment.service.ts` | `REPLENISHMENT: replenishmentExecutionReason` is registered in the engine's provider map (§3). |
| DECISIONS | Codex's D-048 stays in place; Claude's D-050–D-054 follow. D-049 was reserved by Codex and is unused. New: D-055 and D-056. |
| AI_JOURNAL, ARCHITECTURE, REQUIREMENTS, TEST_PLAN | Both agents' sections are kept in full. Codex's journal entry has no J-number, so there is no collision with J-049. The integration entry is J-050. |
| Auto-merged: `migrations.int.test.ts`, `tests/helpers/database.ts`, PROGRESS | Checked by hand: the table, grant and truncate lists hold both features' objects. |

## 3. How the two features work together

- **One transaction.** A command runs its handler, including replenishment's in-transaction effects: automatic planning after a held or applied reservation or a confirmation, and automatic reservation of waiting orders after a replenishment. Then Codex's `afterExecute` assignment pass runs, before the operation is stored. Replenishment tasks created by those effects are therefore assigned in the same transaction. They are attributed to the initiating command's actor and named as its trigger (`replenishment.plan`, `order.reserve`, `task.confirm`).
- **The executable-state provider.** `replenishmentExecutionReason` (in `replenishment.execution.ts`) runs after Codex's generic checks. It refuses work whose reserve stock has expired, is frozen or is short, whose source or pick face is blocked or inactive, or whose batch or expiry is missing. Its reason text appears in the Tasks queue. Without the registration, every replenishment task would stay queued with "no executable-state provider". The integration tests prove this: three of the four fail when it is removed.
- **Picking release stays manual.** `order.release` with `assigneeUserId: null` creates unassigned PICK tasks, and the assignment pass then assigns them in AUTOMATIC mode. With an explicit assignee, or in MANUAL mode, nothing changes.
- **Defaults are unchanged:** `assignment_mode = MANUAL`, `picking_strategy = DIRECT`, members not available for automatic assignment. With these the application behaves as submitted.

## 4. Changed shared contracts

- **Contracts (`@wms/contracts`)**
  - New modules `auto-assignment` and `replenishment`.
  - `taskTypeSchema` and `INTERNAL_MOVEMENTS` gain `REPLENISHMENT`.
  - `taskSchema` gains the optional `replenishment` field (policy, trigger, basis).
  - `confirmTaskSchema` gains the `REPLENISHMENT` variant (the putaway scan shape).
  - Existing fields are unchanged.
- **Command kernel:** `createCommandRunner` takes an optional `afterExecute(ctx, commandName)`. It is never called on replay.
- **Tasks:** the start of a `REPLENISHMENT` task rechecks its source, and the confirmation runs `afterTaskConfirmation`.
- **Orders:** in a DEDICATED warehouse, allocation for SKUs with an enabled policy uses only pick-face stock. Otherwise the order waits with the "Waiting for replenishment" hold reason.
- **HTTP:**
  - `/assignment*` (Codex);
  - `/replenishment*` (Claude).
  Both are manager-only, idempotent and audited.
- **Web:**
  - Tasks shows the automatic assignment panel.
  - Operations → Replenishment.
  - The worker task view shows why a replenishment task exists.

## 5. Migrations

- **Order:** `AutoAssignment1797811200001`, then `Replenishment1797897600000` (10 in total). Both are additive with defaults and have a `down`.
- **Prerequisites:**
  - the migrator and runtime roles provisioned as today;
  - `pnpm db:migrate` run with the migrator role before the new application starts.
  No manual data step and no backfill. Grants for `replenishment_policies` are in the migration.
- **Clean install:** verified by `migrations.int.test.ts` (empty schema, rerun is a no-op, tables, grants, revert and reapply) and by `pnpm demo` (resets, applies 10).
- **Upgrade from the assessment schema, local only:**
  1. A temporary detached worktree at `f4fbd7d` built `wms_demo` in this worktree's container: 8 migrations, the assessment demo, and its walkthrough's activity.
  2. The integrated `pnpm db:migrate` applied exactly the two new migrations; a rerun applied none.
  3. Every table's row count, the total units and checksums of balances, orders, tasks and audit events were identical before and after.
  4. The upgraded data defaults to MANUAL, DIRECT and unavailable members, with no policies.
  5. On that upgraded database, the integrated demo fixture and the walkthrough in §6 passed. The assessment records were still byte-identical afterwards.
  6. The temporary worktree was removed.

## 6. Demonstration

**Environment.** Isolated environment of this worktree: Docker project `wms-operational-automation`, PostgreSQL **55561**, API **33840**, demo **33841**, browser tests **33842**, Vite **5261**. The ignored `.env` holds fresh local-only credentials.

**Setup:**
```sh
pnpm build
pnpm demo              # resets only the local wms_demo, serves http://localhost:33841
pnpm demo:automation   # in a second terminal: the INT-01 fixture next to the assessment demo
```

**What `pnpm demo:automation` creates**
- Locations: zone `RPL` with dock `RPL-RCV`, reserve `RPL-RES-1/2`, pick faces `RPL-PF-1` (RPL-RICE, min 20, max 60) and `RPL-PF-2` (RPL-OIL, min 10, max 40, demand only), `RPL-PACK` and `RPL-STAGE`.
- A second worker `worker-2`, created in the validated `*_demo` database only.
- Dedicated picking, both workers available and AUTOMATIC mode, each set with a reason.
- **Threshold scenario:** RPL-PF-1 holds 15, below its minimum. The manager plans and a 45-unit `MIN_MAX` refill is created.
- **Demand scenario:** order `RPL-O-3` for 25 RPL-OIL is held with "Waiting for replenishment: RPL-OIL needs 25 at its pick faces; 0 available there.", and a 25-unit `DEMAND` refill is created.
- Both refills are assigned automatically. `worker` already holds two tasks (the assessment demo's receipt and an open putaway), so the least-loaded rule gives both to `worker-2`.

**Walkthrough.** Sign in at http://localhost:33841 with the `SEED_*` passwords; `worker-2` uses `SEED_WORKER_PASSWORD`.
1. **Manager → Tasks** (`/manager/tasks`): automatic mode, available members and **Recent automatic decisions** with trigger and workload. **Operations → Replenishment** (`/manager/replenishment`): both refills, the live plan and the waiting order.
2. **As `worker-2`, Tasks:**
   - Open the RPL-OIL refill and start it.
   - Scan `RPL-RES-2`, `RPL-OIL`, `RPL-PF-2`, then confirm 25.
   - Result: `RPL-O-3` is now RESERVED automatically (audit `order.reserve-after-replenishment`).
3. **Manager → Orders → RPL-O-3:**
   - Release picking to `RPL-PACK` without choosing a worker.
   - The PICK task is assigned automatically.
4. **As the assigned worker:**
   - Pick from `RPL-PF-2` to `RPL-PACK`.
   - The manager then creates the PACK, STAGE (to `RPL-STAGE`) and DISPATCH tasks without an assignee. Each is assigned automatically.
   - The worker completes them in the existing outbound workflow. RPL-O-3 is DISPATCHED.
5. **As `worker-2`:** complete the RPL-RICE refill (`RPL-RES-1` to `RPL-PF-1`, 45).
6. **No eligible worker:**
   - Make both members unavailable on Tasks.
   - New work stays unassigned, and the queue shows "No active warehouse member is available and eligible for automatic assignment."
   - The manager can still assign by hand.
7. **Manual mode:**
   - Switch assignment back to MANUAL; manual assignment works as before.
   - Switch picking back to DIRECT on Replenishment; allocation is then the assessment behaviour.

**Scripted check of steps 1–7.** It ran through the same HTTP API the pages and the scanner use, with 20 checks. It passed on a fresh demo and on the upgraded copy. The script is not committed. The integration tests in §7 cover the same flow in-process.

**Stopping.** Ctrl-C stops the demo. `docker compose -p wms-operational-automation down` stops the database; add `-v` to delete it.

## 7. Verification

Actual results are in [TEST_PLAN](TEST_PLAN.md) under "INT-01". New: `apps/api/tests/integration/operational-automation.int.test.ts`, with four tests:
- the full threshold and demand flow to dispatch with two workers;
- no eligible worker;
- the provider refusing expired reserve stock;
- MANUAL mode with DIRECT picking unchanged.

## 8. Decisions requiring the owner

- **Accepted (owner direction, recorded only):** D-055, the operational directions given in the INT-01 task.
- **Proposed, awaiting the owner:**
  - D-048: automatic assignment (Codex);
  - D-050 to D-054: dedicated picking and replenishment;
  - D-056: integration design.
  - Also D-047 (submission branch), which predates this work.
- D-055 approves directions only. It does not approve the design detail of D-048 or D-050–D-054.

## 9. Known limitations

- **Demand above the combined pick-face maxima.** A single order line above the sum of its SKU's pick-face maxima can never be reserved whole under dedicated picking. It is flagged `exceedsPickFaceCapacity`, skipped in the FIFO queue so it does not block later orders, and needs a manager (D-053).
- **A refill waits for room.** Reserved units stay on the face until they are picked, so a face at its maximum reports NO_ROOM. The refill is planned after the pick (`PICK_CONFIRMED`).
- **Unassigned-task audit on every pass.** Every pass in AUTOMATIC mode writes a `task.auto-unassigned` audit row per queued task (Codex's design). The audit trail grows with queue length × commands.
- **Time-only changes need a manager action.** Allocation runs after commands. A change caused only by time, such as an expiry passing, is picked up only when the manager runs **Allocate**.
- **Assignment depends on workload, not location.** It ignores travel and zones and uses workload, then user ID. It does not balance across workers when one is busier, as in the demo.
- **Strategy switches apply forward only.** Switching to DEDICATED does not move existing commitments. Release stays manual (FR-008).

## 10. Deployment and rollback prerequisites (not performed)

**Deployment**
- The owner's approval of D-048, D-050–D-054 and D-056.
- An independent review of this branch.
- A merge decision; this branch is not merged.
- A database backup before migrating.
- `pnpm db:migrate` with the migrator role, then deploy the application image.
- A hosted smoke test.
- The defaults keep the submitted behaviour until a manager opts in.

**Rollback**
- **Behaviour only (preferred):** set assignment to MANUAL and picking to DIRECT. No schema change is needed.
- **Application only:** superseded by INT-02: the baseline walkthrough passed on the upgraded schema before replenishment data; after REPLENISHMENT records its actual task/movement response schemas reject data. MANUAL/DIRECT does not make an image-only rollback safe afterwards. See the current release checklist.
- **Schema (recommended path):** restore the pre-migration backup and redeploy `f4fbd7d`.
  - Both migrations have a `down`, but the repository has no revert command. Only `db:migrate` exists, and the integration tests use TypeORM's `undoLastMigration`.
  - A `down` drops policies, settings and availability.
  - `Replenishment`'s `down` fails and rolls back (migrations run in one transaction) while REPLENISHMENT tasks or movements exist, because the restored type CHECKs reject them.


## INT-02 — final corrections and acceptance

The genuine independent REVIEW-REP-01 findings and failed probes are preserved; Codex then implemented the owner-requested corrections. These corrections are author-validated, not self-approved independent review. Scope and directions: D-057 (Accepted as directions only). No new migration, contract field, dependency or inventory-kernel change.

| Finding | Correction commit | Exact implementation points |
|---|---|---|
| High R01: effective capacity / waiting queue | `47e5473` | `apps/api/src/modules/replenishment/replenishment.capacity.ts` shared configured maximum; used in `replenishment.planner.ts` room/oversize and `replenishment.execution.ts` waiting-order capacity. |
| Medium R02: role transition / outstanding work | `e17ddc8` | `replenishment.config.ts` source-promotion guard; `replenishment.execution.ts` source role checks in start, confirmation and `replenishmentExecutability`; `SOURCE_NOT_RESERVE` provider reason. |
| Medium R03: disabling unavailable policy | `2c972af` | `replenishment.config.ts`, `updatePolicyCommand`: full placement validation on enable, shape/version/auth/audit retained on disable; outstanding claims stay. |
| Medium R04: false planning success | `7620c3f` | `apps/web/src/features/replenishment/data.ts`, `replenishmentFeedback`, consumed in `ReplenishmentPage.tsx`; creation and unresolved need reported separately. |
| Queue precision regression | `f2d5ff8` | `apps/api/src/modules/auto-assignment/assignment.service.ts`, `queued`: retain SQL `ORDER BY created_at,id` rather than re-sorting millisecond Dates. |

**Registration checklist (already present and tested):**

- `apps/api/migrations/index.ts`: `AutoAssignment1797811200001` then `Replenishment1797897600000`. Ten total. INT-02 changes neither migration.
- `packages/contracts/src/index.ts`: exports both extension contracts. Existing task/movement enums contain REPLENISHMENT; old app response contracts are incompatible once this data exists.
- `apps/api/src/modules/auto-assignment/assignment.service.ts`: `assignmentEngine` registers `REPLENISHMENT: replenishmentExecutionReason`. Do not create a second engine or omit this registration.
- `apps/api/src/app.ts`: shared runner `afterExecute: assignmentEngine.afterExecute` and replenishment task confirm handler. Effects/reservation/planning precede the assignment pass in the same warehouse-locked transaction. Replay does not rerun effects.
- `apps/api/src/modules/replenishment/replenishment.execution.ts`: `afterTaskConfirmation` / waiting-order reservation use existing order/task commands and stock primitives. No second lifecycle; release remains manager-only.
- `apps/api/tests/helpers/database.ts`: both extension tables included in truncation; `migrations.int.test.ts` checks runtime grants/defaults/down/reapply. No extra INT-02 registration required.

**Actual results:** 342 unit, 411 integration, 81 browser, 100 provisioning checks passed; lint/typecheck/production build passed. Production-image TLS/seed/migration/smoke/walkthrough/graceful-stop rehearsal passed. External demonstration: 23 checks on upgraded baseline; 25 on clean install, including manager views/RPL 3D and mobile execution of an automatically assigned refill. Browser suite also covers fake-camera decoding/refusal. Full logs and limits: [acceptance](reviews/INT02_ACCEPTANCE_CODEX.md).

**Migration outcome:** populated assessment schema upgraded 8 → 10 with all original columns/rows of all 23 pre-existing tables unchanged; defaults MANUAL/DIRECT/unavailable and zero policies preserved; no-op rerun. Baseline app's real walkthrough passed before extension data. Old response contracts reject new typed records afterwards; `down` with such data fails atomically with 23514, preserving all rows/history. Behavior rollback keeps this application, disables automatic/dedicated settings and explicitly resolves active work. Full rollback uses a tested pre-upgrade restore and physical reconciliation, not row deletion. No hosted compatibility claim.

**Local demonstration (this correction worktree):** Node 24.24.0 / pnpm 10.34.10, ignored `.env` with fresh local-only secrets, paired runtime/migrator URLs to `wms_demo` at localhost:55571, `DEMO_PORT=33951`. Other isolated ports: API 33950, browser 33952, Vite 5271. Supply SEED_* variables from `.env.example` with actual local passwords. Stop a previous demo before resetting.

```sh
corepack pnpm install --frozen-lockfile
docker compose -p wms-automation-final up -d
corepack pnpm build
corepack pnpm demo
# In a second terminal, after “Demo ready”:
corepack pnpm demo:automation
```

Open http://localhost:33951. Manager and worker passwords come from `.env`; `worker-2` uses `SEED_WORKER_PASSWORD`. Follow §6's oil 25 → automatic reserve → manager release → pick/pack/stage/dispatch and rice 45 walkthrough. `demo` resets local data; use `pnpm demo --keep` only to inspect existing activity. `demo:automation` requires a fresh fixture and refuses duplicate RPL SKUs; availability is explicitly enabled by the fixture, not by migration. Do not run or bypass local-demo guards against hosted databases. Ctrl-C stops the app; `docker compose -p wms-automation-final stop` stops only this project's database without deleting its volume.

**Deterministic policy:** tasks have no priority field; full stored creation timestamp then UUID. Choose available active warehouse member with fewest OPEN/IN_PROGRESS/EXCEPTION tasks, then UUID; increment workload per assignment. Manager/worker roles remain eligible under existing assignment rules. No shifts, qualifications, travel or per-worker zone access are maintained or invented. Unknown provider and blocked work fail closed. Already assigned/started work stays assigned. Manual unassignment suppresses auto-allocation for that command; a later lifecycle pass can allocate it if AUTOMATIC remains enabled.

### Proposed design details for owner approval

The amendment authorizes directions and ordinary corrections; it does **not** approve these full designs. D-048, D-050–D-054 and D-056 remain **Proposed**. D-055/D-057 record directions only.

| Decision | Consequences in this candidate | Alternative to consider |
|---|---|---|
| D-048 automatic assignment | Explicit availability, oldest-first/least-active-work, UUID ties, shared in-transaction command hook and audit. Queue scans and unassigned auditing scale with commands × backlog; no scheduler or travel optimization. | Keep MANUAL / manager Allocate; a separately designed asynchronous dispatcher would require retry/concurrency policy. |
| D-050 strategy and storage role | DIRECT default, opt-in DEDICATED, storage boolean roles. Strategy changes affect new allocation; roles cannot strand outstanding work. | Separate location types or reject strategy changes with existing commitments; larger migration/operational restrictions. |
| D-051 policies/new task and movement | One SKU policy per face, ordinary task claims/lifecycle, distinct REPLENISHMENT reporting; disabling keeps work. New enum values prevent baseline app-only rollback after activity. | Reuse PUTAWAY (weaker distinction/audit) or add a separate lifecycle (more complexity). |
| D-052 deterministic planning | Available + incoming, threshold/demand max need, net source/capacity, FEFO/FIFO, same-transaction trigger planning. No continuous optimizer; temporary full faces wait for picks. | Manager-only planning or a separately approved scheduled/optimized planner. |
| D-053 waiting orders | Dedicated stock only, whole-order reservation, per-SKU FIFO; skip permanently oversized/other-SKU-held orders; worker confirmation reserves, manager releases. Oversize requires manager capacity/policy/strategy action. | Partial-order buffering or commitment transfer would change frozen reservation/custody semantics; auto-release would change manager control. |
| D-054 provider contract | Read-only type-specific executability, fail closed, ordinary task.assign. No invented workforce qualifications. | Hardcode replenishment into assigner or maintain a second work lifecycle; both increase coupling. |
| D-056 integration | Ordered additive migrations, single registered provider, replenishment effects then assignment in one transaction and audit actor. A worker command can reserve/plan/assign; command snapshot may precede final assignment. | Post-commit processing would require delivery/retry/consistency design; retain independent manual features. |

Remaining operational limits and assessment defects are preserved in §9 and the acceptance report. Rich-data integration is optional, evaluated only after the corrected automation candidate is pushed and passes CI; it cannot delay this delivery. Release/rollback steps: [owner checklist](INT02_RELEASE_CHECKLIST.md).
