# Backend refactoring review checklist

**Future milestone guidance:** use after acceptance of consolidated main, not to expand the current release task. Use with [Engineering standards](ENGINEERING_STANDARDS.md), the accepted architecture and [regression coverage map](BACKEND_REGRESSION_GAPS.md). Mark each item checked or explain why it is inapplicable. Require evidence for changed persistence, not just a statement that the ORM handles it. An independent reviewer completes the disposition.

## Change record

- Candidate/base commits, module owner and approved FR/AT/decision references:
- Change kind: formatting / move-only / persistence / rule or formula (separate changes where possible):
- Public commands, errors, DTOs and database objects affected:
- Exact commands run, counts, failures, skipped checks and disposable resource identity:
- Unchanged behavior demonstrated, limitations, remaining regressions and reviewer disposition:

## Scope and interfaces

- [ ] Production diff matches the declared scope; no unrelated formatting, symbol renames, migration edits, dependency churn or accepted-policy changes.
- [ ] Route middleware, target extraction, shared Zod validation and error code/status semantics are preserved. Request input is allowlisted, not spread into an entity/save.
- [ ] APPLIED, committed HELD and thrown rollback outcomes retain their distinct result/envelope semantics. A hold is not converted into a failure/rollback.
- [ ] Dependencies read in a clear direction. Repository/lifecycle primitives do not import command definitions back; extraction preserves effect/finalization order, including early D-036/FA-01 guards.

## Transaction and generated SQL

- [ ] The command kernel remains the single transaction owner. Every adopted repository comes from `ctx.manager`; read repositories come from the supplied snapshot manager. No global repository, nested transaction or cached request manager appears.
- [ ] READ COMMITTED mutation isolation, local lock timeout, warehouse → user → session/membership protocol, operation insertion order and deferred constraints remain effective.
- [ ] Reviewer inspected representative generated SQL **and parameter bindings** for each changed write/lock/join path. The evidence identifies the trigger/operation that produced it; credentials and sensitive values are excluded.
- [ ] WHERE criteria include the required warehouse, identity, state and expected-version checks. Foreign references are scoped on every relevant join/write. A nonmatching guarded update checks affected rows and preserves its error.
- [ ] Actual lock mode, target and ordering match the old contract. No accidental table-wide locking or loss of locking occurred through a join/builder change. Cross-warehouse operations remain independent.
- [ ] A failure injected after the real business write rolls back domain rows, ledger, commitments/tasks, audit and operation. Retrying the original key then applies once. Test the adopted repository path, not only a test-only command.
- [ ] No external/network work, automatic ORM retry or multi-query-runner concurrency was inserted inside the transaction. Query-count changes do not substitute for behavior evidence.

## Entities, row shapes and data types

- [ ] EntitySchema matches the explicit migration's schema/table/column names, nullability and types for the adopted fields. `synchronize` remains false; no cascades/listeners/eager writes introduce effects.
- [ ] IDs, version increments and timestamps keep their approved sources. `@VersionColumn` or an automatic `updateDate` does not silently replace expected-version checks or the captured command clock.
- [ ] DATE stays a date string under UTC and warehouse time zones; timestamptz remains an instant. Null, absent data and zero stay distinct in repository results and DTOs.
- [ ] Money/decimal and bigint aggregates retain exact strings/arithmetic across driver → repository → mapper → DTO. No unchecked Number conversion, scale loss, scientific notation or premature rounding was introduced.
- [ ] Critical SQL projections have explicit owned shapes. A missing required field fails explicitly; generic `query<T>()`, an assertion or `?? 0` does not conceal a renamed/missing alias.
- [ ] Task/order/commitment relationships have one coherent representation. Every changed task-kind mapping is exercised with its required and forbidden references; output still passes the public Zod schema.

## Warehouse isolation and authorization

- [ ] Worker/manager, assignee, other-warehouse, inactive/revoked session and membership paths are enforced server-side and tested where changed. Self-assignment grants no inventory bypass.
- [ ] Actor/session/membership revalidation under the warehouse lock still occurs before new effects; a caller authenticated before waiting cannot act after revocation.
- [ ] Historical replay occurs before current task assignment/state checks but still requires current authorized warehouse access. Foreign actors/warehouses never receive another actor's stored result.
- [ ] SQL values are bound; identifiers/sorts are trusted/allowlisted. Error/log evidence exposes neither secrets nor raw SQL/database internals to clients. Runtime grants and private `wms` schema remain unchanged.

## Idempotency, races and audit

- [ ] Command name, target, canonical validated payload/reason and actor/warehouse key scope are unchanged. Changed payload/target/command under a used key returns the established 409, with no new effects.
- [ ] Concurrent identical requests apply once; a replay/lookup is historical and appends no ledger/audit/operation. The same key works after a rollback; committed HELD remains HELD when replayed later.
- [ ] Race tests use independent connections and observable barriers, exercise relevant orderings and check invariants after commit. Deadlock-victim assumptions are controlled/documented rather than made probabilistic with sleeps.
- [ ] Audit captures actor, operation, time, reference/reason and meaningful before/after values. Append-only grants/triggers remain effective for both runtime and owner mutation attempts where relevant.

## Inventory and physical workflow invariants

- [ ] Stock still changes only through approved ledger primitives. No ORM balance save/update/delete, hidden counter patch or trigger bypass appears.
- [ ] Physical balances remain nonnegative; paired internal moves conserve stock. Receipts, dispatch, signed adjustments and authorized removals are counted once, including identification transfers and separate unidentified custody.
- [ ] `Q = S + F + D + H + R`, F equals physical fulfilment custody, and order-line totals remain valid. Storage backing and independent claims are not double-subtracted; explicit deficits/frozen unsupported claims are not silently clamped away.
- [ ] New allocations use eligible compatible storage, deterministic FEFO/FIFO and warehouse-local expiry. Restricted/expired/unidentified goods never become normally available; unknown-age provenance remains truthful.
- [ ] Source claims and destination unit/weight capacity include physical, unidentified and pending loads. Confirmation converts its own claim without double counting; unknown relevant weights fail closed under a configured limit.
- [ ] Loss revalidates commitments and retains physical uncertainty. Short picks do not become automatic losses. Started work and cancellation are reconciled; stock is never made eligible by an automatic physical reversal.
- [ ] Cancellation/return/replacement/repack preserve custody and task-claim lifecycles. Complete shipment/dispatch deducts once; incomplete/cancelled dispatch and abnormal unresolved departures remain blocked under approved behavior.
- [ ] Relevant inventory/order/outbound oracles run after every changed mutating scenario, including rejection, retry, rollback and contention—not only the happy path.

## Reads, planning and final verification

- [ ] Multi-query views/counts/pages use one READ ONLY REPEATABLE READ snapshot; another actor's concurrent commit cannot mix incompatible settings, counts or stock. GET introduces no mutation or revalidation.
- [ ] Planning retains covered-day evidence, known-zero versus unavailable, separate synthetic history, no demand/backing double-counting, exact multi-day workforce denominator and missing-cost/rate disclosure. Formula changes are reviewed separately from extraction.
- [ ] Pagination retains deterministic ordering, literal search escaping, scoped totals and boundary coverage. No silently capped operational aggregate is represented as a global count.
- [ ] Selected adopted files pass Prettier, repository lint/typecheck/build and relevant production-handler regressions. Existing assertions were not weakened to accommodate changed SQL/results.
- [ ] TEST_PLAN/PROGRESS and the handoff contain actual evidence and limitations. Independent reviewer findings are resolved or explicitly outstanding; author validation is not labeled independent acceptance.

**Disposition:** Ready / changes required / blocked. Record severity, file references and exact remaining acceptance conditions. Do not accept a change solely because it has fewer SQL calls, more entities or a passing formatter.
