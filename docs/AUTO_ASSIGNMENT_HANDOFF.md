# AUTO-01/02 — automatic assignment handoff

Experimental extension; author implementation, independent review pending. The assessment submission and its known RV-02 limitations are unchanged. No merge, deployment, assessment tag or hosted-data change is authorized or performed.

## Baseline and isolation

- Verified local and remote `assessment/final` and peeled `v1.0.0-assessment`: **`f4fbd7dbb1d1a894cc460689d0a01ddf5e29d854`**. Claude's replenishment worktree started at exactly this SHA. Application baseline is `c0e8b48` plus submission docs.
- Branch `codex/auto-assignment`; worktree `/Users/tanishksharma/Documents/Buncha/wms-auto-assignment` retained for review/demo.
- Docker project `wms-auto-assignment`, its own container and volume, PostgreSQL **55521**, API/demo **3251**, browser tests **3151**. Vite uses **5251** and proxies to 3251 through local `WMS_WEB_PORT`/`WMS_API_PROXY` overrides. The production-build demo needs no Vite server.
- Ignored `.env` contains fresh local-only credentials and URLs into this container. Never copy another worktree's environment. Test, E2E, demo and sentinel databases are separate within this container. No hosted database was accessed.

## Storage and shared modules

`apps/api/migrations/1797811200001-AutoAssignment.ts` (`AutoAssignment1797811200001`) adds:

| Table | Column | Default |
|---|---|---|
| warehouses | assignment_mode (MANUAL/AUTOMATIC) | MANUAL |
| warehouses | assignment_version (positive integer) | 1 |
| warehouse_memberships | auto_assignment_available (boolean) | false |
| warehouse_memberships | auto_assignment_version (positive integer) | 1 |

Existing rows retain manual behavior. Settings and availability commands require the current version and a stated reason. Availability is manager-maintained consent for automatic allocation, **not** a qualification, shift scheduler or interpretation of the aggregate planning `available_workers` estimate. Manual assignment still accepts every active warehouse member under the existing rules, including manager self-assignment.

No new tables, dependencies, task types or inventory rules. No changes to existing task assignment/start/confirmation handlers. New module `apps/api/src/modules/auto-assignment`, shared contracts `packages/contracts/src/auto-assignment.ts`, manager panel `features/tasks/AutoAssignment.tsx` and focused tests. Small shared changes: migration index, contract index, app composition, optional command-runner callback, manager Tasks page, migration tests, Vite dev-server environment overrides and append-only docs.

## Actual policy

1. Read all unassigned OPEN tasks with positive remaining work and no start timestamp. Existing assigned OPEN, IN_PROGRESS, EXCEPTION and terminal tasks are never automatically reassigned.
2. Process the existing queue order: `created_at ASC, task.id ASC`. The baseline has **no task priority field**; no numeric priority or type preference is invented.
3. Evaluate generic location/product/source/placement checks and a read-only executable provider for the task type. Reuse current inbound source, stock-state, outbound order/custody/package/snapshot and placement guards. Blocked locations, frozen/unsupported stock, holds and unmet supported package states retain their tasks in the queue.
4. Candidate members require active user, active membership in the same warehouse, explicit automatic availability, and any supplied task-specific worker eligibility predicate. There are no maintained skills, qualifications, per-worker zone permissions or specialized handling certificates in the baseline; none are inferred. Location capability checks do not certify workers.
5. Choose fewest assigned OPEN + IN_PROGRESS + EXCEPTION **tasks**, then ascending user UUID. Quantity and estimated hours do not weight workload. Increment the selected person's workload before considering the next task.
6. Invoke the existing `assignTaskCommand.execute` in the same transaction. Existing assignment audit remains; an additional `task.auto-assign` event records policy version, trigger, explanation, candidate IDs/workloads and chosen workload before assignment. A failed selection records `task.auto-unassigned` and a reason; it does not change the task or release claims.

The originating command's existing warehouse lock serializes allocation, manual assignment and lifecycle changes. Candidate user/membership share locks protect eligibility against deactivation. Unexpected provider/assignment/database errors roll back original effects, assignments, audits and operation together. Expected non-executable conditions become queue reasons. Replay returns the stored operation without running the callback again. Automatic decisions inherit the initiating actor/operation; a worker confirmation can trigger a pass only because a manager enabled warehouse automatic mode. New explicit allocation/settings/availability commands are manager-only in the existing kernel.

## Entry points and triggers

All routes are scoped under `/api/v1/warehouses/:warehouseId`:

| Route | Purpose |
|---|---|
| GET /assignment | Manager-only mode, active members/availability/workload, complete unassigned OPEN queue with current reasons, last 20 automatic decisions |
| POST /assignment/settings | `{mode, expectedVersion, reason}` |
| POST /assignment/members/:userId/availability | `{available, expectedVersion, reason}` |
| POST /assignment/allocate | `{reason}`; manager may explicitly allocate in either mode |

POST routes require same-origin protection, session/membership revalidation and Idempotency-Key using existing mechanisms. The original `/tasks/:id/assign` command remains the manual override and is audited normally.

`createCommandRunner({afterExecute})` calls the optional callback after the command handler and before operation persistence. `app.ts` injects `assignmentEngine.afterExecute`. In AUTOMATIC mode, successful existing commands evaluate the queue: this covers creation, availability changes and supported dependency/hold/location changes. Manual `task.assign` skips the automatic pass so assigning or unassigning is preserved for that command. A later lifecycle event or explicit allocation can assign a manually unassigned task. No existing assignee is overwritten.

The command response retains its original handler snapshot; a task returned by a creation handler may therefore precede the automatic assignment in that same transaction. The existing web mutation invalidates warehouse queries; GET /tasks and GET /assignment show committed assignments. Audits identify all automatic effects in the same operation. API consumers must refresh after mutation rather than infer final assignment from an original creation DTO.

## Replenishment integration

No unintegrated code is imported. `createAssignmentEngine({providers, workerEligibility})` accepts:

- `ExecutableProviders`: task type → `(EligibilityContext, TaskRecord) => Promise<string | null>`. Return null only when executable; otherwise a manager-readable reason. The context contains the transaction/snapshot manager, warehouse and business date. Providers must be **read-only**, warehouse-scoped, deterministic and use integrated authoritative dependency/source/zone/handling information.
- `WorkerEligibility`: optional `(context, task, userId) => Promise<boolean>` to narrow the existing active/available membership candidate set when actual qualification/access data exists. Check eligibility before workload ranking.

After integrating Claude's task type, compose `{...executableProviders, REPLENISHMENT: integratedExecutableProvider}` at the exported engine instance in `assignment.service.ts` (and supply a worker predicate if the integrated data requires it). Both the read model, explicit command and lifecycle callback use that same instance. The provider must verify replenishment dependencies and backing using Claude's authoritative abstraction. Unknown task types remain unassigned with an explanation. Do not simply alias replenishment to PUTAWAY or PICK.

Read-only observation of Claude's worktree found migration `Replenishment1797897600000`: its timestamp follows this migration, and its name is distinct. **Integration conflicts to reconcile:** migration index ordering, contract exports, `app.ts`, `migrations.int.test.ts`, docs appended to PROGRESS/REQUIREMENTS/ARCHITECTURE/DECISIONS. D-048 is this branch's next free baseline ID; renumber if replenishment reserves it too. Keep both migration tests and append all migrations rather than replacing either list. No integrated replenishment behavior has been tested on this branch.

## Demonstration

With Node 24.24.0 and pnpm 10.34.10, in this worktree:

```sh
docker compose -p wms-auto-assignment up -d db
pnpm install --frozen-lockfile
pnpm build
pnpm demo
```

`pnpm demo` resets only this local `wms_demo`, migrates, seeds synthetic data and serves http://localhost:3251. For an already prepared demo, `pnpm --filter @wms/api demo --keep` preserves its data. Use the SEED_MANAGER/SEED_WORKER credentials from ignored `.env`.

1. Sign in as manager, open **Tasks**. Mode starts Manual; all members start Unavailable for automatic assignment. Existing assignment selectors still work.
2. Enter a reason in **Task assignment**, set **Automatic**. Existing explicitly assigned tasks remain assigned. An unassigned task stays in the queue with a reason until a member is available.
3. Toggle **Demo Worker** to Available. Queued executable tasks are assigned immediately. Open **Recent automatic decisions** to see the explanation. Unassigned-task reasons remain visible.
4. Create an inbound expectation with no receipt assignee; its task is automatically allocated. Sign in as that worker in a separate browser and start it using the existing workflow.
5. Give an unstarted task to another active member using the existing assignment selector; the override remains. In-progress work cannot be reassigned.
6. Return to Manual, create an unassigned expectation, then use **Allocate unassigned tasks** with a reason. Mode stays Manual. Show the Audit page for automatic decisions and manager changes.

To show balancing, provision a second synthetic member using the existing seed CLI in **this local database only**, mark both available and compare active task counts. No new user-provisioning feature is included.

## Limits and validation

No background clock/shift scheduler, membership administration UI, notification service, worker qualifications or new dependency lifecycle. Changes made outside the command runner and time-only changes need **Allocate unassigned tasks**. Availability is explicit and does not expire. Manual overrides can select active unavailable members as before. A newly blocked already assigned task retains its assignment; ordinary execution guards still protect its start/confirmation. Large queues are processed transactionally without pagination or a performance claim; the UI lists every unassigned task and only the last 20 decisions, while the audit trail retains all decisions.

No independent acceptance, load/hardware/hosted test or replenishment integration claim. Existing assessment limitations remain. D-048 implementation details are proposed for review under the owner's explicit implementation authorization; no accepted assessment decision is silently superseded.

Actual final validation and commit references: see TEST_PLAN AUTO-01/02 and the delivery report. No result is inferred from an earlier branch's test counts.

## Implementation commits and publication

- Design checkpoint: `ebf590c`.
- Engine/contracts/migration/transaction tests: `e2fbe433dffdc0885bc705f7e50bfd653f61b813`.
- Manager controls/browser tests/local Vite isolation: `584a11c73473ca24381b387febf7e0a9b491469b`.
- Final documentation is a separate commit on the same branch. The delivery report records the final pushed SHA and observed GitHub Actions result; local results above do not imply CI success.
