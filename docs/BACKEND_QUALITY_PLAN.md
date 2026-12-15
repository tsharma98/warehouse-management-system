# Backend quality plan

> **Status at submission (2026-12-16):** still a plan; not started. `main` has not been merged ([SUBMISSION](SUBMISSION.md)).

Claude Code, 2026-12-15. **A plan only: no refactoring has been done.** Work starts after the release is merged to `main` and accepted, and after the owner approves the first task.

It turns Codex's [assessment](reviews/FINAL_ENGINEERING_QUALITY_CODEX.md) (EQ-01 to EQ-05), [standards](ENGINEERING_STANDARDS.md), [review checklist](BACKEND_REFACTOR_REVIEW_CHECKLIST.md) and [regression gaps](BACKEND_REGRESSION_GAPS.md) (RG-01 to RG-07) into small pull requests. Line numbers are for `33ef0d0`; its API source equals `b3b0119`, which Codex's standards used.

## Goal

A new engineer can read one use case from top to bottom and change it safely. Fewer SQL strings are a side effect, not the target.

| Today (API source, measured 2026-12-15) | |
|---|---|
| Database tables with an entity | 4 of 23 |
| `ctx.manager.query` calls | 143 |
| Lines over 160 characters | 122 in 17 of 49 module files. The longest has 1,429 |
| Where they are | `planning.report.ts` 23, `outbound.service.ts` 18, `recovery.commands.ts` 16, `adjustments.commands.ts` 13, `orders.service.ts` 11, `adjustments.routes.ts` 10 |

The command kernel, ledger and receiving code are readable already. They are not targets.

## Rules for every task

- One pull request each, normally under 400 changed lines. The other agent reviews it with the checklist.
- A task either moves, formats or changes code. Never two of these together.
- No change to business rules, API contracts, error codes, migrations, lock order or audit content. If a test must change its expectation, stop and ask.
- Use only the transaction's manager: `ctx.manager.getRepository(…)`, or the manager given by `readSnapshot`. Never the global data source.
- Gate for each one: lint, typecheck, build, unit, integration and browser suites pass. Compare with the results recorded just before the task.

**Keep as SQL:** locks and timeouts, the ledger, commitment changes, eligibility and capacity queries, constraints, triggers and grants.

**Do not "simplify":** the repeated check for an open exception before a cancellation is finalised. `finalizeCancellation` releases safe stock *before* its last check, so the early check is what keeps D-036 safe.

## Tasks in order

| ID | Task | Type | Depends on | Risk | From |
|---|---|---|---|---|---|
| BQ-01 | Workflow map and fresh baseline | Docs | Merged `main` | None | Order 1 |
| BQ-02 | Adopt a formatter; format `orders` and `adjustments` | Format | Owner decision | Low | Order 1 |
| BQ-03 | Move reconciliation and reads out of the adjustments router | Move | BQ-02 | Low | EQ-03 |
| BQ-04 | Move outbound and audit reads out of their routers | Move | — | Low | EQ-03 |
| BQ-05 | Break the import cycle between tasks and recovery | Move | — | Low to medium | EQ-05 |
| BQ-06 | `ZoneEntity`, the first real repository | Change | BQ-01 | Medium | EQ-01, RG-01, RG-03 |
| BQ-07 | `LocationEntity`, `SkuEntity`, identifiers | Change | BQ-06 | Medium | EQ-01 |
| BQ-08 | One warehouse lookup | Change | BQ-06 | Low | EQ-01 |
| BQ-09 | Format and name things in `outbound`, `recovery`, `planning` | Format | BQ-02 to 05 | Low | Order 1 |
| BQ-10 | One task record and one way to create a task | Change | BQ-05, 09 | High | EQ-02, RG-04 |
| BQ-11 | Order and task entities for routine updates | Change | BQ-07, 10 | Medium | EQ-01 |
| BQ-12 | Separate *reserve* from *replace backing* | Change | BQ-09, 11 | High | Assessment, workflow section |
| BQ-13 | Typed planning queries | Change | BQ-09 | Medium | EQ-02, RG-02, RG-05 |
| BQ-14 | Planning calculations as pure functions | Move | BQ-13 | Medium | EQ-04 |
| BQ-15 | Measure, then fix slow reads | Change | BQ-11 | Medium | FA-09, RG-06 |

RG-07, the deadlock test that could fail at random, is already done in `eb1d106`.

**First milestone: BQ-01 to BQ-06.** It improves the parts the owner found hardest to read and proves the entity approach on the simplest table. Decide on the rest after that.

### Smallest useful start

Recommended if time allows only a little after the merge. Four small pull requests, in this order. They need no new dependency, entity or migration, and each can be reverted on its own.

| Order | Task | Why it is worth it | Why it is safe |
|---|---|---|---|
| 1 | BQ-01, workflow map and baseline | An evaluator can follow one order through the code. Every later change needs the baseline | Documentation only |
| 2 | RI-02, refuse a NUL character with 400 | The only known server error that a user can trigger | One check in the shared request schema, with one test per list |
| 3 | BQ-03, adjustments router | A business command with locks and stock checks is hidden in a router, next to SQL of over 1,000 characters on one line | Code is moved, not changed. The `reserve-adjust` tests cover it |
| 4 | BQ-05, cycle between tasks and recovery | Tasks and recovery import each other today | One function is moved. The cancellation tests R01 to R10 cover it |

BQ-03 does not have to wait for the formatter (BQ-02): the moved code keeps its layout, and formatting follows separately. Leave BQ-02 and BQ-06 out of this start. One needs a decision on a dependency, the other introduces a new way to write data. Stop after any step if the deadline is close.

## Task details

### BQ-01 · Workflow map and baseline
- **Change:** one page that follows reserve → release → pick → pack → stage → dispatch, and cancel → recover. It names the file and function for each step, and what a *held* result saves. Record test results for the accepted `main`.
- **Done when:** the reviewer can trace one order through the code with it.

### BQ-02 · Formatter
- **Modules:** `modules/orders/*`, `modules/adjustments/*`, one configuration file, `package.json`.
- **Owner decision:** a new development dependency. Codex evaluated Prettier 3.10.3 with a 120-character limit.
- **Change:** layout only. Migrations, evidence and the lockfile are excluded. Formatting does not touch SQL text inside strings.
- **Risk:** hides other changes, so nothing else goes into this pull request.
- **Tests:** all suites. Review the diff without whitespace.

### BQ-03 · Adjustments router
- **Modules:** `adjustments.routes.ts`: the command `reconcile` (line 15) and the SQL of `GET /inventory/adjustments` (line 59, 1,126 characters).
- **Change:** move `reconcile` unchanged to `reconcile-adjustment.command.ts`. Move the reads to `listAdjustments` in `adjustments.queries.ts`. The router only connects addresses.
- **Risk:** opening a second transaction, or parsing the request differently.
- **Tests:** `reserve-adjust` (stale count, violation that still exists, worker refused, replay) and the browser test for a corrected violation.

### BQ-04 · Outbound and audit reads
- **Modules:** `outbound.routes.ts:21`, `audit.routes.ts:28`, the package read at `tasks.routes.ts:77`, the snapshot helper in `orders.routes.ts`.
- **Change:** named query functions that receive the snapshot's manager.
- **Tests:** `outbound-recovery`, `final-acceptance` (FA-05 audit access), `order-pagination`.

### BQ-05 · Task lifecycle
- **Modules:** `closeTaskRemainder` (`task.commands.ts:239`), used by recovery and receiving. `task.commands.ts` in turn imports `afterOutboundConfirmation` from recovery.
- **Change:** move the function unchanged to `tasks/task.lifecycle.ts`.
- **Risk:** changing the order of steps when a cancellation finishes.
- **Tests:** `cancellation-safety` R01 to R10, `final-acceptance` FA-01 and FA-04, `inbound` close short.

### BQ-06 · ZoneEntity
- **Modules:** `db/entities.ts`, `catalog.repository.ts:133` (`findZone`), the zone commands in `catalog.commands.ts`.
- **Change:** an `EntitySchema` that matches the migration. `findZone`, create and rename use it through `ctx.manager`. Rename keeps the expected version in its condition and checks that one row changed.
- **Risk:** TypeORM could set its own times or versions. Values must still come from `ctx.now` and the command.
- **New tests first:** (RG-01) a successful zone write whose audit record then fails must leave nothing behind, and the same key must then succeed once. (RG-03) every column goes to the real table and back.
- **Tests:** `catalog`, `migrations`, `append-only`.

### BQ-07 · Locations and products
- **Modules:** `catalog.repository.ts` (`findLocation`, `findSku` and the column lists), `catalog.commands.ts`, `catalog.queries.ts`. One pull request per table.
- **Change:** as BQ-06. Costs stay exact text, weights stay whole grams. Load and capacity checks stay SQL.
- **Risk:** `findLocation` and `findSku` are also used by the ledger and by placement checks, so their results must stay identical.
- **Tests:** `catalog` (tightened limits, concurrent creates), `inventory-core`, `planning` (unit costs).

### BQ-08 · Warehouse lookup
- **Modules:** seven statements read `wms.warehouses` directly, for example in `orders.routes.ts`, `planning.report.ts` and the kernel. `WarehouseEntity` lacks the planning columns.
- **Change:** complete the entity and use one read function. **The kernel's locking read stays as it is.**
- **Tests:** `command-kernel`, `planning` settings, `dates`.

### BQ-09 · Dense modules
- **Modules:** `outbound/*`, `recovery/*`, `planning/*`, the remaining long lines in `tasks/*`. One pull request per folder.
- **Change:** format first. In a second pull request, rename local names such as `o`, `p`, `b` to `order`, `payload`, `balance`. Database names S, F, D, H and R stay.
- **Tests:** all suites.

### BQ-10 · One task model
- **Modules:** `insertTask` (`task.repository.ts:268`), `newTask` (`outbound.service.ts:79`), `taskOrder` (`outbound.service.ts:57`), which reads again what `TaskRecord` leaves out.
- **Change:** add order, commitment and recovery fields to `TaskRecord`. Use one typed insert. Keep one of `invalid` and `transition`, which create the same error. Space and stock claims and audit stay visible in each use case.
- **Risk:** high. All eight task types depend on it.
- **New tests first:** (RG-04) for each task type, which references are required, which are forbidden, and that a reference from another warehouse is refused.
- **Tests:** `inbound`, `inbound-safety`, `outbound-recovery`, `cancellation-safety`, `milestone-b`.

### BQ-11 · Orders and tasks, routine updates
- **Modules:** `markOrder`, order create and edit in `orders.service.ts`; assign and progress in `tasks/`.
- **Change:** entities and conditional updates. Reservation, commitments and custody stay SQL.
- **Risk:** losing a version or state condition.
- **Tests:** RG-01 for each changed write; `reserve-adjust` stale edits; `command-kernel`.

### BQ-12 · Reservation flow
- **Modules:** `allocationCommand(replace, releasedWork?)` at `orders.service.ts:142`.
- **Change:** two named commands, `reserveOrder` and `replaceBacking`, that share one planner. Each reads as load → check → plan → apply → audit. `reallocateOrderCommand` (line 238) is exported without the handling of released work and nothing uses it; remove it.
- **Risk:** high. A refused reservation must still save its hold, and replacement records must still link to what they replace.
- **Tests:** `reserve-adjust` (all or nothing, first expiry, replacement links, concurrent orders), `outbound-recovery` replacement cases, AT-06 to AT-09.

### BQ-13 · Typed planning queries
- **Modules:** `planning.report.ts:7–8`. `Row` accepts any column name, and `bi(undefined)` becomes zero, so a misspelled column would look like a real zero.
- **Change:** `planning.queries.ts` with one named row type per query, checked with the existing Zod library.
- **New tests first:** (RG-02) a missing column must fail. (RG-05) sums above JavaScript's safe range, four-decimal costs, unknown and zero arrive unchanged.
- **Tests:** `planning` AT-18, 19, 21 and 22.

### BQ-14 · Planning calculations
- **Modules:** `report`, lines 12 to 172.
- **Change:** move the formulas unchanged to `planning.calculations.ts`: forecast, workforce, valuation, utilisation, recommendations. `report` loads, calculates and returns, still in one snapshot.
- **Tests:** the same known results, plus unit tests for unknown versus zero.

### BQ-15 · Measure first
- **Modules:** `listOrders` (`orders.queries.ts`) reads each order separately. Reservation gets slower as order history grows (FA-09).
- **Change:** measure with a realistic history, then fix the slowest part. An index needs a migration and its own approval.
- **Tests:** `order-pagination`, concurrent reservations, and the recorded measurements before and after.

## Separate small fix

**RI-02:** a NUL character in a list search returns 500 instead of 400. It changes behaviour, so it is not part of a refactoring task: reject it in the shared request schema and add one test per list.

## Not planned

A new ORM, decorators, a base-controller hierarchy, API versions, an event bus, a workflow engine, or a rewrite of the ledger. Nothing in the approved requirements needs them.
