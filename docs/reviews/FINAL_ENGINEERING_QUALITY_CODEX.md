# Backend engineering quality and maintainability assessment

Candidate `45daa6e`, 2026-12-14. Review only; examples below are **proposed code**, not implemented or approved decisions. Correctness verdict and actual test results: [independent revalidation](FINAL_ACCEPTANCE_REVALIDATION_CODEX.md), [execution evidence](evidence/FINAL_REVIEW_EXECUTION.md).

**Assessment:** the backend has strong transactional safeguards and useful executable business evidence, but its routine persistence, typing and workflow organization need substantial improvement. The owner's readability concern is supported by the actual code. It is feasible to improve this incrementally without replacing the command kernel, ledger, PostgreSQL constraints or inventory model.

Much of the densest code—orders, adjustments, outbound/recovery and planning—comes from **earlier Codex contributions**. This assessment applies the same standard to those files; it is self-assessment of that code, not independent acceptance. Claude's recent fixes are generally small and understandable. Previously accepted infrastructure is discussed only where the owner explicitly requested an engineering assessment, not to reopen its correctness acceptance.

## What the code contains

Static counts use the TypeScript AST on `apps/api/src/**/*.ts` at the candidate; migrations, scripts and tests excluded. They are descriptive measurements, not quality targets.

| Observation | Evidence |
|---|---|
| 68 API source files, 7,984 physical lines | Source inventory |
| **234 SQL `.query(...)` calls across 34 files** | AST call expressions; **143** are specifically `ctx.manager.query(...)`. This excludes `req.query` accesses |
| 173 query calls supply a generic result type | Generics assert what a result is; they do not check SQL against the database schema |
| Only **4 registered entities for 23 application tables** | [entities.ts:108](../../apps/api/src/db/entities.ts#L108), eight migrations. Entities cover warehouse/user/session/membership. Operational tables have interfaces and SQL rather than TypeORM entities |
| Largest files by physical lines | `inbound.commands.ts` 487, `ledger.ts` 486, `catalog.commands.ts` 466. Their length alone is not a defect; several have clear comments and boundaries |
| Densest files | `planning.report.ts`: 172 lines/16,774 characters; final return line **1,429 characters**. `orders.service.ts`: 238 lines/15,450 characters; `recovery.commands.ts`: 198 lines/14,923 characters |
| Large mixed functions | `report`: lines 12–172; `inboundOrderDetail`: 111–243; adjustment loss `execute`: 60–161; allocation command `execute`: 145–235. The command kernel is also long, but its one documented protocol makes that less concerning |
| Formatting/tooling | Strict TS, `noUncheckedIndexedAccess`, type-aware ESLint, consistent type-import rule; all passed. No formatter/check script and no consistent enforced layout. Two-space foundation/inbound style coexists with compressed four-space/one-line later code |

The transaction model is a strength: D-033's context visibly carries one manager, actor, clock and audit function; writes normally use that manager, and multi-query views use a read-only repeatable-read snapshot. The HTTP adapter and Zod contracts are useful existing boundaries. Inventory invariants in the database and integration oracles are valuable protection during refactoring.

Even `WarehouseEntity` maps only foundation fields; later planning/version fields are read through separate raw row shapes. Entities, SQL projection rows, domain records and public DTOs serve different purposes, but their duplicated field knowledge should have explicit owners rather than grow independently.

## SQL: what to keep and what to change

| Keep explicit SQL or a carefully equivalent query builder | Prefer transaction-scoped entities/repositories or typed builders |
|---|---|
| Warehouse/user lock acquisition and local lock timeout in `operations/run-command.ts` | Simple warehouse-scoped entity lookup, existence checks, assignments and status/configuration updates |
| PostgreSQL constraints, triggers, composite FKs, deferral, null-safe identity uniqueness and least-privilege grants in migrations | Zone/location/SKU/order/task persistence that currently repeats column lists, `$n` positions and mapping |
| Ledger movement insertion/projection and explicit atomic bucket shifts in `inventory/ledger.ts`, `commitments.ts` | Routine operational reads after canonical metadata exists; use explicit joins/projections where appropriate |
| Eligibility/capacity/set-based financial and demand read models where SQL makes the rule clearer | Large SQL queries embedded directly in HTTP route callbacks should first become named query functions, even if SQL stays |
| Specialized `RETURNING`, conflict handling and guarded updates when they express the exact contract | Repeated one-column SELECTs used only because the typed row omitted an already-known relationship |

`FOR UPDATE` is not itself a reason to avoid TypeORM: query builders can express locking. Conversely, converting a clear PostgreSQL invariant into a chain of ORM calls can make it harder to audit. Judge the actual statement and generated SQL. **Do not replace `ctx.manager` with a global repository.** A repository obtained from `ctx.manager.getRepository(...)`, or from the manager passed into `readSnapshot`, stays inside the required transaction. Never open a nested transaction inside a repository, use eager cascades, or update balances through ORM saves.

## Representative changes, with risks and coverage

### EQ-01 — Medium: routine SQL is the default because entity metadata stops at foundation

References: [catalog.repository.ts:133](../../apps/api/src/modules/catalog/catalog.repository.ts#L133), [catalog.commands.ts:49](../../apps/api/src/modules/catalog/catalog.commands.ts#L49), [task.commands.ts:72](../../apps/api/src/modules/tasks/task.commands.ts#L72), [entities.ts:1](../../apps/api/src/db/entities.ts#L1).

The current repository files are helpful named boundaries, but mostly wrap SQL strings. A routine field rename requires updating DDL, interfaces, SQL columns, result aliases, argument ordering and DTO mapping independently. A generic `query<ZoneRecord[]>` checks none of that against schema metadata. There is no database-specific reason for this lookup to be handwritten SQL.

Before (actual lookup):

```ts
const [row] = await db.query<ZoneRecord[]>(
  `SELECT id, code, name, version FROM wms.zones
   WHERE warehouse_id = $1 AND id = $2`,
  [warehouseId, zoneId],
);
return row;
```

After (proposed, once a migration-matching `ZoneEntity` is registered):

```ts
export async function findZone(
  db: EntityManager,
  warehouseId: string,
  zoneId: string,
): Promise<ZoneRecord | undefined> {
  const zone = await db.getRepository(ZoneEntity).findOneBy({
    warehouseId,
    id: zoneId,
  });
  if (!zone) return undefined;
  return { id: zone.id, code: zone.code, name: zone.name, version: zone.version };
}

// The command passes its existing transaction, never the global DataSource:
const before = await findZone(ctx.manager, ctx.warehouse.id, ctx.target);
```

Keep `EntitySchema`; decorators and a new ORM are unnecessary. Add canonical metadata one table/module at a time, with `synchronize:false` and migrations still authoritative. Preserve explicit numeric/date types, warehouse predicates, supplied `ctx.now`, version checks, error semantics and disabled cascades. `@VersionColumn` alone is not optimistic authorization or an expected-version WHERE condition. For writes, prefer controlled `insert`/`update` over saving an arbitrary request-shaped object.

**Risk:** medium. ORM timestamp defaults, generated IDs, numeric transformers and partial-save semantics can change behavior. **Required coverage:** existing catalog stale-version/uniqueness/warehouse/claim-invalidation tests, plus a downstream-failure rollback test proving the migrated repository uses the supplied manager. Compare resulting SQL where locking or guarded updates matter. No migration or inventory refactor needed for the first step.

### EQ-02 — High maintainability risk: SQL results can look typed while required fields are missing

References: [planning.report.ts:7](../../apps/api/src/modules/planning/planning.report.ts#L7), [line 39](../../apps/api/src/modules/planning/planning.report.ts#L39), [line 106](../../apps/api/src/modules/planning/planning.report.ts#L106), [planning.settings.ts:7](../../apps/api/src/modules/planning/planning.settings.ts#L7), [task.repository.ts:15](../../apps/api/src/modules/tasks/task.repository.ts#L15), [outbound.service.ts:57](../../apps/api/src/modules/outbound/outbound.service.ts#L57).

`Record<string,string|null>` lets any column name compile. `bi` then accepts `undefined` and substitutes zero. A misspelled alias can therefore become a plausible zero-valued report. Settings have a runtime Zod mapping, which is better, but still duplicate metadata. `TaskRecord` omits `orderId`, `commitmentId` and recovery fields added by outbound; downstream code re-queries those relationships and creates additional row shapes. Non-null assertions and `unknown[]` existence rows are widespread substitutes for explicit contracts. Strict TS is valuable but cannot validate asserted database rows.

Before (actual fragments):

```ts
type Row = Record<string, string | null>;
const bi = (n: string | number | bigint | null | undefined) => BigInt(n ?? 0);
const stock = await db.query<Row[]>(/* aggregate SQL */, params);
const money = (key: string) => {
  // ...
  const units = bi(s[key]);
  // ...
};
```

After (proposed read-model boundary, using the existing Zod dependency):

```ts
const quantityText = z.string().regex(/^\d+$/);
const stockValuationRowSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  unit_cost: z.string().nullable(),
  physical: quantityText,
  available: quantityText,
  damaged: quantityText,
  near_expiry: quantityText,
  eligible_near_expiry: quantityText,
  expired: quantityText,
});
type StockValuationRow = z.infer<typeof stockValuationRowSchema>;
type ValueBucket = 'physical' | 'available' | 'damaged' | 'near_expiry';

const rows = z.array(stockValuationRowSchema).parse(
  await db.query(STOCK_VALUATION_SQL, params),
);
const unitsIn = (row: StockValuationRow, bucket: ValueBucket): bigint =>
  BigInt(row[bucket]);
```

Give each retained SQL projection its own concrete row type; validate critical complex boundaries or establish schema/contract tests. Keep decimal costs as exact strings, quantities as bigint during aggregation and dates as warehouse-local date strings. Expand `TaskRecord` from one canonical persistence shape instead of introducing a second outbound task model. Narrow `newTask`'s `type`, `purpose` and `condition` strings with existing contract types; use discriminated inputs where nullability actually depends on task type. Avoid a generic validation framework for every SELECT.

**Risk:** medium for row-boundary changes, higher if calculations/defaults also change. **Required coverage:** missing/renamed aggregate field must fail explicitly, not yield zero; all planning golden values/unknown costs/coverage/date and large-integer cases; task-type mapping and wrong-reference tests. Keep fallback removal separate from formula changes.

### EQ-03 — Medium: HTTP files contain domain commands and substantial persistence

References: [adjustments.routes.ts:15](../../apps/api/src/modules/adjustments/adjustments.routes.ts#L15), [line 59](../../apps/api/src/modules/adjustments/adjustments.routes.ts#L59), [outbound.routes.ts:21](../../apps/api/src/modules/outbound/outbound.routes.ts#L21), [audit.routes.ts:26](../../apps/api/src/modules/audit/audit.routes.ts#L26).

The adjustment router owns version/count checks, capacity/weight/homogeneity rules, exception resolution, state writes and audit. Its read handler compresses two query projections into one long line. The new audit route is readable but still owns query construction and DTO mapping. Outbound detail also builds its read model in the router. A new engineer must inspect HTTP files to find business rules; services cannot be understood independently of Express.

Before (actual structural fragments):

```ts
// adjustments.routes.ts
const reconcile: CommandDefinition<z.infer<typeof reconcileAdjustmentSchema>, unknown> = {
  name: 'adjustment.reconcile', roles: ['MANAGER'],
  reason: p => p.reason,
  async execute(ctx, p) {
    const b = await findBalance(ctx, p.balanceId);
    // version/count checks, SQL reads, placement rules, UPDATE, audit
  },
};
r.post('/inventory/adjustments/reconcile', ...member,
  commandHandler(runner, reconcile, reconcileAdjustmentSchema,
    p => reconcileAdjustmentSchema.parse(p.body).exceptionId));
```

After (proposed structure; existing checks are moved intact first):

```ts
// adjustments/reconcile-adjustment.command.ts
export const reconcileAdjustmentCommand: CommandDefinition<
  ReconcileAdjustment,
  { resolved: true }
> = {
  name: 'adjustment.reconcile',
  roles: ['MANAGER'],
  reason: payload => payload.reason,
  execute: reconcileAdjustment,
};

// adjustments.routes.ts: HTTP wiring only
r.post('/inventory/adjustments/reconcile', ...member,
  commandHandler(runner, reconcileAdjustmentCommand, reconcileAdjustmentSchema,
    req => reconcileAdjustmentSchema.parse(req.body).exceptionId));
```

Next, give reads named `listAdjustments(db, warehouseId, query)` / `getOutboundDetail(...)` functions and explicit DTO mappers. Keep `readSnapshot` outside those query functions and pass its manager through. Extract named predicates for the long placement conditional only after the behavior-preserving move. Reusing the existing adapter avoids a second authorization/replay path. Repeated body parsing in target callbacks is a small cleanup opportunity; changing that adapter is not necessary for the initial move.

**Risk:** low for a pure move, medium for later query/predicate changes. **Required coverage:** unchanged error code/status/message, auth/warehouse checks, stale count/version, blocked/weight/unknown-weight/mixed-SKU cases, injected-failure rollback and append-only audit. Compare successful result and operation identity before/after; do not open another transaction inside `reconcileAdjustment`.

### EQ-04 — High maintainability risk: one report mixes SQL, formulas, missing-data policy and presentation

References: [planning.report.ts:12](../../apps/api/src/modules/planning/planning.report.ts#L12), [line 69](../../apps/api/src/modules/planning/planning.report.ts#L69), [line 103](../../apps/api/src/modules/planning/planning.report.ts#L103), [line 171](../../apps/api/src/modules/planning/planning.report.ts#L171). Earlier Codex code; Claude changed recommendation evidence only.

The 161-line function contains 11 queries, history coverage, backing math, demand forecasting, staffing, valuation, utilization, recommendation text and one very large DTO return. Small formula or label changes require scanning persistence and unrelated calculations. Compressed physical line counts understate the responsibility count. The existing `Exact` module is a good foundation and should remain.

Before (actual formula and return fragments):

```ts
const required = complete && config.productiveHoursPerDay
  ? totalHours.div(Exact.decimal(config.productiveHoursPerDay)
      .mul(new Exact(BigInt(horizon)))).ceil()
  : null;
// ... further queries, valuation and recommendations ...
return { calculatedAt: now.toISOString(), businessDate: today, horizonEnd,
  /* settings, history, forecast, workforce, financials, locations, recommendations */ };
```

After (proposed orchestration, inside the caller's existing snapshot):

```ts
export async function report(
  db: EntityManager,
  warehouseId: string,
  now: Date,
  query: PlanningQuery,
): Promise<PlanningReport> {
  const input = await loadPlanningInput(db, warehouseId, now, query);
  const forecast = calculateForecast(input);
  const workforce = calculateWorkforce(input, forecast);
  const financials = calculateValuations(input);
  const locations = calculateUtilization(input);
  const recommendations = buildRecommendations({
    input, forecast, workforce, locations,
  });
  return toPlanningReport({
    input, forecast, workforce, financials, locations, recommendations,
  });
}
```

Start with two or three cohesive files (`planning.queries.ts`, `planning.calculations.ts`, existing report coordinator), not one file per arithmetic expression. Extract existing formulas verbatim before changing names or algorithms. Use named types for missing evidence and units. Keep reads in one snapshot, the same captured instant/business date, exact arithmetic, overlap disclosure and rounding at presentation. Do not parallelize against a single query runner to imply independent snapshots.

**Risk:** medium/high: missing-data, duplicate-demand and rounding rules are business-sensitive. **Required coverage:** inherited AT-18/19/21/22 golden values, distinct orders, multi-day denominator, missing versus known-zero evidence, loss cost snapshots, read-only and repeatable-read tests. Pure formula tests should prove meaningful cases; avoid duplicating every implementation line in tests.

### EQ-05 — Medium: cyclic command dependencies obscure the complete lifecycle

References: [task.commands.ts:1](../../apps/api/src/modules/tasks/task.commands.ts#L1), [line 239](../../apps/api/src/modules/tasks/task.commands.ts#L239), [recovery.commands.ts:10](../../apps/api/src/modules/recovery/recovery.commands.ts#L10), [adjustments.commands.ts:148](../../apps/api/src/modules/adjustments/adjustments.commands.ts#L148).

Generic task commands call recovery finalization; recovery commands import a task-lifecycle mutation back from the task-command module. This is an actual runtime import cycle. The type-only imports from outbound confirmations are not themselves a runtime cycle. A reader tracing a confirmation crosses task commands → outbound handler → ledger/commitments → recovery finalizer, then potentially back to task helpers. Similar task creation logic lives in `newTask` and `insertTask`, with different row shapes.

Before (actual reciprocal imports):

```ts
// tasks/task.commands.ts
import { afterOutboundConfirmation } from '../recovery/recovery.commands.js';

// recovery/recovery.commands.ts
import { closeTaskRemainder } from '../tasks/task.commands.js';
```

After (proposed first, behavior-preserving move):

```ts
// tasks/task.lifecycle.ts: existing closeTaskRemainder body, unchanged
export async function closeTaskRemainder(
  ctx: CommandContext,
  task: TaskRecord,
  resolution: Record<string, unknown>,
): Promise<number> { /* existing counter update and discrepancy resolution */ }

// Both command modules import the primitive; it imports no command definitions.
import { closeTaskRemainder } from '../tasks/task.lifecycle.js';
```

Use one typed task insertion function after its inbound/outbound field requirements are reconciled; leave claims/audit orchestration explicit in each use case. Later move cancellation coordination out of a collection of HTTP-facing command definitions if that makes the workflow easier to follow. A generic workflow engine, inheritance hierarchy or event bus is unnecessary.

**Risk:** low/medium for the move; high if finalization order is changed. **Required coverage:** cancel before/after start, acknowledgement/reconciliation, partial recovery, loss, expiry replacement/repack, dispatch uniqueness, replay and rollback. **Do not remove the apparently repeated FA-01 open-exception guard:** the current finalizer releases safe S/D backing *before* checking final terminal eligibility. The caller's early guard also preserves D-036's deficit representation. A tidy-looking deduplication could change real behavior.

## Organization, conventions and an engineer's workflow

The top-level domain modules are sensible for this application. The inconsistency is within them: some have commands/repository/queries/DTO/routes, while orders mixes everything in a service, adjustment reconciliation lives in a router, and recovery is called through another command-definition file. Scope folders by business capability and use the same small set of responsibilities. Split a file when a named use case/read model can be understood separately, not because an arbitrary line limit is reached.

The requested Buncha example makes its main flow discoverable through named stages and a recognizable `exec`/service entry point. Adopt that useful property: a reserve or cancellation coordinator should read as load → validate → plan → apply → audit/result. The reviewed example also has deep version/controller layers and loose `any` types; those are not requirements for WMS. A plain function can provide the same readability. No business reason for multiple API versions, a base-controller hierarchy or per-request class construction exists in this approved scope.

The current reserve workflow requires reading `orders.routes` → `allocationCommand(replace, releasedWork?)` → eligibility queries → inventory commitments → outbound regeneration. The boolean mode and inline optional callback interface make its two behaviors harder to scan. First name/export the collaboration contract and plan types, then consider separate `reserveOrder`/`replaceBacking` coordinators sharing a small allocation planner. Preserve intentional hold-side effects and immutable replacement lineage. Do not treat `HELD` as an exception/rollback.

Use descriptive local names (`order`, `payload`, `warehouseId`, `sourceBalance`) instead of `o`, `p`, `id`, `b` in long orchestrators. The Q/S/F/D/H/R column names are documented domain notation; preserve the persisted/API contract and explain them at the mapping boundary. Name query functions by what they return and mutations by the business operation. Keep `AppError` and centralized error-envelope handling; consolidate identical transition helpers where it reduces confusion, without creating a universal error factory or losing different business messages. Keep audit snapshots near the operation they explain, with shared mappers for truly identical snapshots.

Formatting is the lowest-risk improvement: choose the team's existing style, format a scoped module, and enforce it with a formatter/check in a separate change. ESLint currently checks useful semantics but accepts very long statements and mixed layout. Do not add dependencies just to rebrand the same architecture. If introducing a formatter, record its concrete reason and owner-approved convention. Do not mix formatting churn with stock-rule refactoring or an accepted migration edit.

## Prioritized incremental plan

| Order | Scope and concrete result | Risk / exit evidence | Timing |
|---|---|---|---|
| 0 | Correct demo runtime/reset target validation; fix browser test synchronization; make older orders discoverable with scoped pagination. See FRV-01/02/03 | Targeted guard/boundary tests; full candidate browser run; independent re-review | **Pre-submission**; no broad rewrite |
| 1 | Add a one-page reserve/pick/cancel workflow map; format orders/adjustments with an agreed check, no behavior changes | Diff contains layout/docs only; existing lint/typecheck and relevant regression smoke | Post-submission, first small PR |
| 2 | Move adjustment reconciliation and HTTP read-model bodies out of routers; move `closeTaskRemainder` to a lifecycle primitive | Preserve auth, one manager/transaction, audit/results; rollback/race tests | Post-submission, separate move-only PRs |
| 3 | Register canonical Zone then Location/SKU entities; replace routine lookup/update SQL with scoped repositories/builders, one module per PR | Metadata matches explicit migrations; decimal/date/version/warehouse/rollback regressions | Post-submission; no ledger/custody rewrite |
| 4 | Complete Task/Order metadata and typed task/commitment relationship reads; narrow inputs and remove duplicate insertion/mapping | All type variants, assignment, capacity/claims, FK guards, idempotency and failure injection | Post-submission; review generated SQL |
| 5 | Extract typed planning queries and pure calculations; name allocation plans/coordinators | Exact known outputs, null/zero distinction, lineage, read snapshot/oracle tests | Post-submission; formula changes separately |
| 6 | Measure list N+1 queries and FA-09 on realistic history, then optimize the measured bottleneck | Same conservation/replay/race behavior plus representative measurements | P1/post-submission; migration changes require a new reviewed change |

Each change should keep kernel transaction ownership, approved policies, ledger-only stock, deferred custody constraints, lock ordering, stored outcome semantics, append-only audit and D-036 intact. Query-count reduction is a useful consequence, not the success criterion; a new engineer being able to understand and safely change one complete use case is the criterion.

No production refactor was performed. No new architecture decision is made by this plan. The immediate correctness defects and incomplete acceptance evidence need fixes; the larger maintainability issues justify scheduled work, not a last-minute wholesale rewrite.
