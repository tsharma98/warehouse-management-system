# Engineering standards

**Documentation recommendations only.** The next backend cleanup milestone starts from accepted, consolidated main. No backend cleanup or new development branch is started under the current release convergence strategy. The earlier standards/tooling checkpoint is preserved at `7dc4a2af761d399ea959f6586f2b016ae1b1ad8f`; its formatter configuration, dependency and scripts are not imported into this UX review branch. Accepted [requirements](REQUIREMENTS.md), [architecture](ARCHITECTURE.md), decisions D-023–035 and frozen inventory contracts govern behavior. The earlier quality assessment is preserved at `b3b011900184375a757f6065f53fda858cd608cd:docs/reviews/FINAL_ENGINEERING_QUALITY_CODEX.md`; use `git show` to read that exact version. Do not use this document to reopen accepted warehouse policy or implement D-036's unresolved departure treatment.

Use the [refactor checklist](BACKEND_REFACTOR_REVIEW_CHECKLIST.md) and [regression coverage map](BACKEND_REGRESSION_GAPS.md) for every backend refactor. This documentation update introduces no formatter tooling, production refactor, entity, migration or symbol rename.

## 1. Tooling and formatting

The repository already uses strict TypeScript 6.0.3 and type-aware ESLint 10.17.0 with typescript-eslint 8.75.0. Keep that semantic checking. The base config enables `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `isolatedModules` and `verbatimModuleSyntax`; API builds use NodeNext/ES2024 and explicit `.js` relative imports. Production builds remove the source-resolution condition. Do not loosen these settings to make a refactor compile.

ESLint enforces type imports, unused variables, recommended type-aware checks and restricted console usage; React rules apply to the web workspace. It currently has no enforced indentation, quote or line-width convention. `skipLibCheck` skips declaration-file checking; it is not permission to cast away an application error. The project does not currently enable `exactOptionalPropertyTypes` or `noPropertyAccessFromIndexSignature`; enabling them is a separate, scoped change, not part of this formatting setup. TypeScript generics on `query<T>()` do not validate database rows.

**Future formatter proposal:** the earlier isolated checkpoint evaluated exact-pinned Prettier 3.10.3 as one development dependency. This branch adds no dependency or package script; recheck the selected version and compatibility against accepted main before any later adoption. It addresses mixed indentation and compressed multi-statement workflows identified in EQ-01–05. The proposal needs no runtime dependency, formatter plugin, import sorter or Git hook; CI adoption is a separate later choice. Prettier is run separately from ESLint, consistent with its [integration guidance](https://prettier.io/docs/integrating-with-linters). Its [installation guidance](https://prettier.io/docs/install) recommends an exact local version.

| Convention         | Rule                                                                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Indentation        | Two spaces, no tabs; continuation layout is formatter-owned.                                                                                                |
| Quotes/terminators | Single-quoted JS/TS strings, semicolons, trailing commas where supported. JSON remains double-quoted.                                                       |
| Width/newlines     | Print width 120, LF and final newline. Width is a formatting target, not a hard maximum; SQL/string contents can remain longer.                             |
| Blocks             | Let Prettier expand statements and argument/object layout. Prefer explicit blocks and named stages when they clarify business flow.                         |
| SQL text           | Prettier does not format or validate SQL inside template literals. Preserve predicates, casts, placeholder order and string content in layout-only changes. |
| Imports            | Prettier does not sort imports. Organize them deliberately as described below.                                                                              |

Proposed configuration: single quotes, a 120-column target and LF, retaining the pinned formatter's two-space/semicolon/trailing-comma defaults. Any future ignore file should protect generated/local output, lockfile generation, accepted migrations and historical evidence. No formatter config is installed on this branch.

Proposed commands for a future tooling adoption; `format` / `format:check` are not installed here:

```sh
# After explicit adoption in the accepted-main cleanup milestone:
pnpm install --frozen-lockfile
pnpm format:check
pnpm format

# For a specific refactor, pass its reviewed files explicitly:
pnpm exec prettier --check apps/api/src/modules/catalog/catalog.repository.ts
pnpm exec prettier --write apps/api/src/modules/catalog/catalog.repository.ts
pnpm lint
pnpm typecheck
```

**Scoped adoption:** the prior checkpoint limited its format/check scripts to configuration, the package manifest and three new documents. Those scripts are historical evidence, not active tooling here. Later adoption should select one owned module, keep layout changes separate from behavior changes and review the file list before any write. Do not run a repository-wide formatting pass during release convergence. Expand a CI/default scope only after explicitly adopting and formatting its files.

The earlier checkpoint left ESLint unchanged and found no formatter conflicts in five representative in-memory backend/contract/web/JS samples. That is historical compatibility evidence, not validation of a future accepted-main baseline. If a future ruleset adds conflicting style rules, resolve that conflict explicitly, potentially with a pinned `eslint-config-prettier`; do not disable semantic rules or run `eslint --fix` blindly after formatting. Formatting cannot certify transaction safety.

An optional read-only `--debug-check` smoke test hit a BigInt AST-serialization error in both Prettier 3.10.3 and a compared 3.9.9 release. Regular formatting/checking, idempotence, exact BigInt literal syntax and ESLint compatibility passed. The prior checkpoint's bounded scripts did not use debug flags; do not report that extra debug check as passing. The [upstream issue](https://github.com/prettier/prettier/issues/20528) describes the same debug-path symptom; our actual results and limits are recorded in the handoff.

## 2. Imports, names and module layout

- For new or substantially edited files, group imports as Node built-ins (`node:`), external/workspace packages, then local relative modules. Use a blank line between groups; sort ordinary imports lexicographically by module path within each group. Preserve intentional side-effect import order. Do not bulk-reorder existing files.
- Use `import type` or inline `type` specifiers under the existing ESLint rule; never introduce a runtime import just to name a type. Retain backend `.js` import suffixes under NodeNext. Do not introduce aliases or export barrels solely for aesthetic consistency.
- Use `camelCase` for values/functions, `PascalCase` for types/EntitySchema values, `UPPER_SNAKE_CASE` for genuine constants, and existing kebab/dotted file conventions such as `task.repository.ts` and `reconcile-adjustment.command.ts`. Existing API/database names remain unchanged.
- Name identifiers by meaning: `warehouseId`, `orderId`, `sourceBalance`, `expectedVersion`, `payload`. Avoid `o`, `p`, `b`, `id` in long coordinators. Preserve documented Q/S/F/D/H/R bucket notation at persistence/contracts boundaries and explain it in mappings; a rename is not a formatter change.
- Prefer positive boolean predicates (`isEligible`, `hasOpenException`) and explicit unit names (`weightGrams`, `quantity`, `unitCost`). Name commands by business intent and reads by their returned view. Extract named predicates when they make a rule auditable, not for every expression.
- Keep capability-based modules under `apps/api/src/modules/<capability>`. Split when a coherent use case, projection or calculation can be read independently. Avoid arbitrary file-size limits, one file per expression, a universal base service/repository/controller, event buses or workflow engines without an approved need.
- A useful orchestration reads as load → validate → plan → apply → audit/result. Keep the order visible. Moving a check or finalizer is a behavioral change even if all helpers have the same names.

## 3. Responsibilities

| Boundary                   | Owns                                                                                                                                    | Passes through / excludes                                                                                                                                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes                     | HTTP path, schema validation, request/response mapping, existing authentication/membership middleware and command adapter.              | No inline business workflow or substantial SQL. Reuse `commandHandler`; do not add a second replay/authorization path.                                                                             |
| Commands                   | Command name, allowed roles, target/reason, approved preconditions, atomic business orchestration, APPLIED/HELD and attributable audit. | Receive `CommandContext`; use its manager/warehouse/actor/clock. No Express dependency or nested transaction.                                                                                      |
| Services/coordinators      | Named use-case stages and collaboration between domain primitives; pure planning when practical.                                        | No hidden HTTP state, independent connection or policy invention. Keep effects and their order explicit.                                                                                           |
| Repositories               | Focused persistence operations through the supplied transaction/snapshot manager; explicit scoped criteria and row mapping.             | No global DataSource access, transaction ownership, authorization bypass, silent default or automatic retry. A repository is not required for every query.                                         |
| Query/read-model functions | Explicit projections and joins, deterministic order/paging, exact aggregates and calculation inputs.                                    | Execute through the caller's READ ONLY REPEATABLE READ manager. Do not revalidate or mutate on GET.                                                                                                |
| Entities                   | Canonical persistence metadata for a deliberately adopted table: schema/table/column names, types, nullability and supported relations. | Use existing EntitySchema, not a new ORM/decorator framework. Metadata follows explicit migrations; `synchronize:false`, no implicit cascades/eager loading/listeners that change command effects. |
| DTOs/contracts             | Validated public input/output shapes, exact numeric/date transport and explicit mapping from persistence/domain values.                 | Reuse shared Zod contracts; never expose password/token hashes or return an entity/request spread as a response/write.                                                                             |

Use the existing `AppError` and centralized error envelope for known rejections; preserve established codes/statuses and keep unexpected failures visible to the rollback/error path. Never turn a committed HELD outcome into a thrown rejection, swallow a database error as success, or expose internal SQL/credentials in a client response.

Small modules may retain combined files if the responsibilities remain clear. These names are an extraction guide, not a mandate to scaffold seven layers. Move existing code intact before changing persistence or formulas. Extract task lifecycle primitives out of command-definition modules to break runtime cycles; keep command handlers and typed primitive contracts separate. Type-only imports are not runtime cycles.

## 4. Choose persistence by the contract

| Choose                                | Suitable use                                                                                                                                                                                            | Review obligations                                                                                                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Transaction-scoped TypeORM repository | Routine lookup/insert/update when migration-matching entity metadata exists.                                                                                                                            | Obtain it from the supplied `EntityManager`; specify warehouse plus identity; allowlist fields; inspect actual timestamp/version/ID behavior. Prefer controlled operations over request-shaped `save()`.                       |
| Transaction-scoped query builder      | Explicit joins/projections, conditional/versioned updates, dynamic approved filters, or locks clearer in builder form.                                                                                  | Check generated SQL and bound parameters, affected-row checks, every joined warehouse/reference and the lock target/order. `setLock` is not proof of equivalent SQL.                                                           |
| Parameterized SQL                     | PostgreSQL-specific locks, `SET LOCAL`, guarded `RETURNING`/conflict operations, ledger/bucket primitives, constraints/triggers/grants, or clearer set-based eligibility/capacity/planning read models. | Name the query/projection, validate critical result boundaries, bind data, allowlist identifiers/sorts, keep schema qualification and transaction scope explicit. A generic result annotation is an assertion, not validation. |

Do not convert clear invariant SQL into many ORM round-trips merely to reduce the SQL count. Conversely, routine SQL should not remain duplicated simply because no canonical metadata was defined. Adopt one table/module at a time. Do not change the frozen inventory implementation or historical migrations under this standards task.

For a mutable use case, all repository/builder/SQL operations share `ctx.manager`. For reads, all participate in the manager passed to `readSnapshot`. Helpers never start another transaction, acquire a global repository, cache request-bound managers, or issue concurrent work against one query runner expecting independent snapshots. External calls and physical instructions stay outside database transactions.

Use explicit result types for retained SQL projections, narrow literal keys rather than `Record<string, string | null>`, and runtime validation at business-critical complex boundaries when warranted. A missing required alias must fail visibly, not become zero. Distinguish database NULL, missing data, a known zero and a missing row. Reuse a canonical task/order persistence shape rather than re-querying fields omitted from parallel interfaces. Narrow command inputs with existing union types where task kind determines valid fields.

Keep numeric/decimal and aggregate bigint values exact; use checked safe-integer conversion only where the public contract requires numbers. Keep DATE as `YYYY-MM-DD` and timestamps as instants; preserve warehouse-local expiry rules. Do not add decimal-to-Number transformers. Entity timestamp/version decorators/defaults are not substitutes for the captured `ctx.now` and the user's `expectedVersion` check. The ledger remains the only stock-write path; ORM entity saves must not mutate balances, audit/history or commitment equations.

## 5. Layout demonstration, without changing a production module

The following illustrates the existing `findZone` query's layout. Both versions use the supplied manager, the same SQL literal and the same parameters. Types are the existing catalog context; this is documentation, not a newly implemented repository.

Compressed input (shown as text so formatting this document preserves the comparison):

```text
const [row]=await db.query<ZoneRecord[]>(`SELECT id, code, name, version FROM wms.zones WHERE warehouse_id = $1 AND id = $2`,[warehouseId,zoneId]); return row;
```

Formatted statements:

```ts
const [row] = await db.query<ZoneRecord[]>(
  `SELECT id, code, name, version FROM wms.zones WHERE warehouse_id = $1 AND id = $2`,
  [warehouseId, zoneId],
);
return row;
```

Layout makes the warehouse predicate and bound-argument order easier to compare; it does not add authorization or validate the row. Repository/EntitySchema adoption is a different change with different required evidence.

## 6. Refactor and review workflow

1. Identify the approved requirement/decision, exact source commit, owning files and observable behavior. Read the quality assessment at the exact b3b0119 Git path above; preserve its warning about the early FA-01/D-036 guard and finalization order.
2. Separate layout, move-only extraction, persistence replacement and rule/formula changes into reviewable commits. Do not rename public or database symbols as incidental cleanup. Avoid editing modules another agent owns.
3. Before replacing persistence, add the applicable [regression gate](BACKEND_REGRESSION_GAPS.md). Assert committed rows, operations, audit, ledger and invariant results; an HTTP 200 alone is insufficient. Preserve HELD as a committed outcome.
4. Provide generated SQL/parameter and transaction-scope evidence for each adopted ORM path. Check effective types and schema metadata against the migration. Use real PostgreSQL and deterministic barriers for races; do not substitute SQLite or sleeps.
5. Run formatting on the selected adopted files, lint, typecheck, build and affected unit/integration/browser suites. Use disposable resources, record actual results/failures/skips in TEST_PLAN, and update PROGRESS and relevant handoffs. Apply the checklist before declaring readiness.
6. Have a different reviewer assess the change. The implementer records evidence but does not self-approve business correctness. No policy or decision changes are implied by formatter success.

The prior [D-039 proposal](reviews/evidence/engineering-standards/D039_AT_7dc4a2a.txt) is preserved as historical evidence, not adopted or accepted on this branch. These recommendations supersede no accepted architecture decision. Historical validation, source commits and the current release boundary are in the [standards handoff](ENGINEERING_STANDARDS_HANDOFF.md).

## 7. Proposed cleanup sequence after release acceptance

The release candidate and owner-approved consolidated main come first. Do not start these work packages tonight or reuse a pre-consolidation backend branch as the milestone base.

| Sequence | Small work package | Exit evidence |
|---|---|---|
| 1 | Map reserve/pick/cancel use cases and record a fresh baseline from accepted main. | Exact baseline, owned files, relevant requirements and existing regression results. |
| 2 | Decide formatter adoption; format one owned module in a layout-only change. | Scoped diff, formatter/linter compatibility and unchanged behavior. |
| 3 | Move reconciliation/read models out of routers and extract lifecycle primitives without changing their order. | Same command/error/hold/audit behavior; rollback and cancellation guards preserved. |
| 4 | Adopt canonical metadata and scoped repositories/builders for one routine persistence path. | Migration/type parity, real production rollback, warehouse/version predicates and generated SQL review. |
| 5 | Extract explicit planning projections and cohesive pure calculations; narrow task/order contracts. | Required-field failures, exact golden values, task-kind/reference and read-snapshot regressions. |
| 6 | Measure before optimizing SQL/query counts. | A measured bottleneck and unchanged conservation/replay/race behavior; separate approval for any schema/policy change. |

Each change needs independent review against the checklist. This is a proposed sequence, not a new release gate or authorization to refactor during convergence.
