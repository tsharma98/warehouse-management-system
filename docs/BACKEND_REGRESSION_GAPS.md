# Backend refactoring regression coverage and gaps

Inspected at **`b3b011900184375a757f6065f53fda858cd608cd`**, as historical input to the future cleanup milestone after accepted consolidated main. This is a coverage review, not a declaration that untested cases currently fail. The earlier tooling checkpoint is `7dc4a2af761d399ea959f6586f2b016ae1b1ad8f`. This branch copies documentation/evidence only; these test counts and inspected paths belong to that b3b0119-based checkpoint, not to the current UX source or a future consolidated candidate. Historical results are in the [standards handoff](ENGINEERING_STANDARDS_HANDOFF.md).

## Existing meaningful protection

| Guarantee                                  | Inspected executable evidence                                                                                                                                                                                                                                                                                                                                                         | What it proves / boundary                                                                                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kernel atomicity/replay/locking            | `apps/api/tests/integration/command-kernel.int.test.ts`: “executes concurrent requests with the same key exactly once”, incompatible command/target/payload, downstream operation failure, HELD replay, reassigned worker replay, revoked access, actor revalidation, warehouse isolation, lock timeout/deadlock.                                                                     | Real PostgreSQL, stored operation/audit assertions and barrier-driven concurrent requests. Test-only probe writes protect the kernel, not every future production repository.                 |
| Catalog versions/scope/configuration       | `catalog.int.test.ts`: zone create/rename/stale version, duplicate/invalid input, conflicting replay, rejected SKU edit atomicity, foreign warehouse references, four concurrent location creates, stored/pending capacity and weight invalidation.                                                                                                                                   | Strong endpoint behavior and business constraints; rejected edits do not prove a successful new repository write rolls back on a later audit/operation failure.                               |
| Inventory consistency                      | `inventory-core.int.test.ts`: conservation, ledger-only writes, deferred F/custody equality, nonnegative stock, Q equation, claims/capacity/weight races, FEFO/FIFO/expiry, unidentified conversion/provenance. `tests/helpers/inventory-oracle.ts` checks postconditions.                                                                                                            | Actual database invariants and permission enforcement, not mocked arithmetic. Keep the oracle plus scenario assertions; an oracle alone does not show the intended business result occurred.  |
| Warehouse authorization/revocation         | `authorization.int.test.ts`, `security.int.test.ts`, `session-concurrency.int.test.ts`, plus per-slice tests.                                                                                                                                                                                                                                                                         | Existing sessions obey role/membership changes; origin/cookie controls and issuance/reset races are exercised. Preserve under-lock actor revalidation during extraction.                      |
| Production rollback and frozen uncertainty | `inbound-safety.int.test.ts`, `reserve-adjust.int.test.ts` allocation operation-insert failure; `outbound-recovery.int.test.ts` pack/dispatch downstream failures; `cancellation-safety.int.test.ts` R01–R10.                                                                                                                                                                         | Tests the real command paths, including cancellation loss replay, package-finalization rollback, recovery, stop races and unresolved D-036. Do not remove apparently duplicated early guards. |
| Dates/precision/planning                   | `dates.int.test.ts` UTC/Asia-Kolkata date/timestamp round-trips; `unit/numbers.test.ts` safe-integer rejection; `unit/planning.test.ts` exact arithmetic above MAX_SAFE_INTEGER and HALF UP. `planning.int.test.ts` AT-18/19/21/22, missing/zero history, synthetic separation, loss cost snapshot, expiry-backed workload, revoked manager, settings rollback, snapshot consistency. | Golden business outputs are useful. The small unit tests call `Exact` directly; they do not independently cover the report's SQL aliases, every mapper or future entity transformer.          |
| Schema/grants/history                      | `migrations.int.test.ts`, `append-only.int.test.ts` and slice tests.                                                                                                                                                                                                                                                                                                                  | Apply/no-op/revert behavior, private schema/runtime privileges and history protections. Existing checks do not compare future operational entity metadata with migration types.               |
| Paged reads and isolation                  | `order-pagination.int.test.ts`: 0/1/200/205 records, held/cancelling older records, literal wildcard search, invalid queries, warehouse totals and a concurrent insert during one snapshot.                                                                                                                                                                                           | Protects new pagination semantics. Preserve ordering/counts in a builder conversion; do not add an unscoped eager join.                                                                       |
| Demo isolation and browser recovery        | `demo-safety.int.test.ts` exercises invalid/mismatched runtime/reset targets and untouched sentinel fingerprints; browser specs cover dropped APPLIED/HELD confirmations, reload/check/retry and synchronized refresh.                                                                                                                                                                | Requires fresh explicit `*_test_demo` fixtures. Never substitute a running demo. Browser coverage from this branch is not acceptance of the separately reviewed PRODUCT-UX redesign.          |

## Prioritized additions before the corresponding refactor

Priority describes the gate for adopting that refactor, not a new product feature or an assertion that the current source is broken. Add scenarios with the implementation owner; the current convergence task starts no backend implementation work.

### RG-01 · P1 · Production repository transaction ownership

**Gate:** first routine SQL → entity/repository write (EQ-01/03).

Existing kernel probe rollback and rejected catalog edit tests are useful but insufficient for a new `getRepository()` call accidentally taken from the global DataSource. Add one actual catalog create/update case that passes its business write, fails the later audit/operation insertion, and verifies the row/version/identifiers, audit and operation all remain unchanged. Retry the same key and verify one final effect. Use the real HTTP/command path, not a mock that only asserts a manager argument was passed. Extend the pattern to each independently migrated write path rather than duplicating it for every field.

### RG-02 · P1 · Required projection field cannot silently become zero

**Gate:** planning query/row-boundary extraction (EQ-02/04).

`planning.report.ts` still uses a broad `Row` index shape and `bi(undefined) → 0`; current golden tests use correctly named SQL columns. Add an explicit missing/renamed required aggregate-field case at the new projection validator boundary. It must fail visibly rather than return a plausible zero valuation/demand. Also retain legitimate SQL NULL/missing evidence handling. This is additional validation needed for the extraction, not permission to change known-zero or unavailable policy.

### RG-03 · P1 · Adopted EntitySchema and generated write behavior

**Gate:** each newly registered operational entity (EQ-01).

Use the migration-created real table to round-trip representative nullable fields, exact numeric/DATE values and the mapped warehouse relationship. Verify explicit schema/column metadata for the adopted fields and inspect generated writes. Assert that IDs, incremented versions and `createdAt`/`updatedAt` use the approved supplied values, especially when the injected command instant differs from database wall time. Ensure cascades/eager writes stay off and `synchronize:false` remains set. Existing migration/grant tests and raw SQL date tests do not exercise absent future entities. Do not create a second full DDL snapshot or brittle snapshot of every ORM alias.

### RG-04 · P1 · Consolidated task-kind and reference mapping

**Gate:** canonical TaskRecord/task insertion/lifecycle extraction (EQ-02/05).

Current workflows cover receipt/QC/putaway/pick/pack/stage/dispatch/recovery across integration files, and database guards reject several wrong order references. They do not form a deliberate contract matrix for a newly consolidated task persistence model. At the changed boundary, exercise the public DTO and required/forbidden order, inbound-line, lot, commitment, source/destination and recovery fields for each relevant kind. Include null versus missing values and a foreign reference. Prefer extending workflow assertions with meaningful identity checks over mirroring mapper assignments field by field.

### RG-05 · P2 · Exact aggregate transport through new ORM/read-model boundaries

**Gate:** decimal/bigint transformer or aggregate-query conversion (EQ-02/04).

Keep the existing `Exact` >2^53 unit case and date round-trip tests. Add a database-to-new-mapper-to-public-result case for an aggregate exceeding Number.MAX_SAFE_INTEGER, a four-decimal cost/rounding boundary, SQL NULL and known zero. Assert exact text and disclosed unavailable values; never seed millions of real orders just to exceed the range—use a controlled test projection with the production boundary. This fills transport coverage that direct arithmetic tests cannot provide. Retain independent golden business totals from real workflows.

### RG-06 · P2 · Query-builder SQL/snapshot equivalence evidence

**Gate:** converting locked, guarded or multi-query reads/writes (EQ-01/03/04).

Existing race and snapshot tests are strong and should be rerun; new SQL must also show warehouse/state/version criteria, binding order, lock clause/target and affected-row handling. Add targeted behavior tests only where the adopted query path is not already exercised—for example, foreign-ID reads on the new repository, a concurrent same-version update, or count/items consistency on a newly split read. Capture representative generated SQL for review. Avoid a blanket snapshot of all SQL text and do not replace real concurrency with mocked builder method calls.

### RG-07 · P2 · Deterministic deadlock-victim test

**Gate:** relying on `command-kernel.int.test.ts`'s deadlock case as a reliable refactor signal.

The test currently assumes that PostgreSQL aborts the command rather than the intentionally conflicting fixture transaction. The PRODUCT-UX author recorded timing-sensitive alternate-victim failures; b3b0119 retains that assumption. Stabilize victim selection/barriers in the owning integration work, or explicitly support/assert both valid victims while still proving the kernel's retryable-503 mapping with a deterministic scenario. Do not hide the failure with broad retries, sleeps, a skip or weakened rollback assertions. This task does not take over Claude's remediation.

## Review limits and use

No new business rules, performance target, policy, entity or production regression implementation is introduced here. P1 gaps above are **conditional adoption gates**, not a claim that the accepted inventory kernel lacks tests or a requirement to finish all backend refactoring before submission. Existing high-value scenarios should be preserved before adding new cases. A green suite with unexercised new repository code is not sufficient evidence; a large test count is not a coverage metric.

The separate PRODUCT-UX findings and any future backend refactor commits are outside this branch's implementation scope. Recheck coverage against the actual refactor candidate and record exact commits, observed failures and reviewer disposition using the [checklist](BACKEND_REFACTOR_REVIEW_CHECKLIST.md).
