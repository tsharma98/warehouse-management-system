# Progress

_Last updated: 2026-12-14 · Target Dec 15 · Deadline Dec 16_

| Area | State |
|---|---|
| INIT-001 | abe3d0b |
| Milestone 01 | Committed/pushed 4e8f3d3 |
| Milestone 02 | Committed/pushed ffacf68 |
| Milestone 03 | Approved, committed and pushed at dcea84d62e611f157501e71f31b32fb2e745c57b (owner verified; remote main confirmed by `git ls-remote` during DOC-004) |
| Domain | Modules 01–05 complete, five exercises, 42 candidate rules; 06–10 pending, targeted parallel learning |
| Milestone 04 / DOC-004 | Owner-approved D-013–028, BP-01–32, groups A–G; two independent design reviews. DOC-004 is **committed and pushed**: on 2026-12-13 Claude Code verified with `git fetch` and `git ls-remote origin refs/heads/main` that remote `main` = local `main` = `40538b3c19d23254c6658fa514b418543fdb815a`. The earlier "not pushed" entry was stale. Local branch `claude/doc-004` points at the same commit (merged) |
| FOUNDATION-001 (+ FIX-001) | **Accepted and merged**: PR #1 → `main` at `c83dbcf` (2026-12-14). Owner-reported evidence: both updated CI runs on `080275d` passed, and Codex's targeted revalidation passed (33 unit, 69 integration and adversarial, 4 E2E tests, 100 provisioning checks). D-029–D-031 accepted; D-032 provisional until actual hosted validation. History: first review FAIL on `522dbca` ([report](reviews/FOUNDATION_001_REVIEW_CODEX.md)), remediated by FIX-001 ([disposition](FOUNDATION_001_REVIEW_DISPOSITION.md)) |
| FOUNDATION-002 | **Accepted and merged**: PR #2 → `main` at `525bf67` (owner-reported). Codex PASS on candidate `93893a7` ([report](reviews/FOUNDATION_002_REVIEW_CODEX.md)); both CI checks passed (owner-confirmed). D-033 accepted |
| INV-CORE | Merged by PR #3 at `669eac3` (verified in local Git history during INBOUND takeover). Frozen contracts remain unchanged; historical validation and decision records below are retained |
| INBOUND | Implementation complete locally on `claude/inbound`, baseline `669eac3`; Claude Code implementation completed by Codex. 136 unit, 179 real-PG integration and 9 browser tests pass; lint/typecheck/build pass. Owner accepted the handoff for integration/independent validation and authorized candidate commit, push and PR on 2026-12-14; merge not authorized. Independent review pending. [Handoff](INBOUND_CONTRACTS.md) |
| Application | Foundation, INV-CORE and the INBOUND candidate: expectation, partial receipt, QC, putaway, task lifecycle and unexpected/unidentified custody with manager/worker interfaces |

## Completed
Product definition and architecture accepted; DOC-004 integrated the accepted [ARCHITECTURE](ARCHITECTURE.md), D-013–028, [REQUIREMENTS](REQUIREMENTS.md) §8, [IMPLEMENTATION_PLAN](IMPLEMENTATION_PLAN.md), [handoff](MILESTONE_04_HANDOFF.md), [review disposition](ARCHITECTURE_REVIEW_DISPOSITION.md); original reviews in [reviews/](reviews/), task prompts in [handoffs/](handoffs/).

FOUNDATION-001 ([task](handoffs/FOUNDATION_001_PROMPT.md)), Claude Code:
- pnpm monorepo `apps/api`, `apps/web`, `packages/contracts`; strict TypeScript; Node 24.24.0 and pnpm 10.34.10 pinned with lockfile ([D-029](DECISIONS.md), accepted 2026-12-14).
- Express app/server split; shared Zod contracts and error envelope; request ids; JSON 404 for unknown API routes; built SPA served same-origin with client-route fallback.
- TypeORM + pg on private schema `wms`; one explicit migration (no synchronize): `warehouses`, `users`, `user_sessions`, `warehouse_memberships`, `operations`, `audit_events`. Separate migration owner `wms_migrator` and least-privilege runtime `wms_runtime`; history append-only via grants plus triggers; DATE kept as `YYYY-MM-DD`.
- Auth: login/logout/me, Argon2id, 256-bit token stored only as SHA-256, DB-clock expiry, revocation, generic failures, failed-login rate limit, HttpOnly SameSite=Lax cookie (Secure in production), opt-in trusted proxy, exact-Origin CSRF check, server-side role check (manager-only `GET /api/v1/warehouses/:id`).
- React sign-in routing by role to protected manager (desktop) and worker (mobile) shells.
- Docker Compose PostgreSQL 17.12 with role provisioning, `.env.example` placeholders, env-driven synthetic seed (no inventory), Playwright, GitHub Actions with a real PostgreSQL service.
- Actual results: [TEST_PLAN](TEST_PLAN.md) §8. Setup: [README](../README.md). Implementation choices: D-029, D-030 (accepted 2026-12-14).

FOUNDATION-001 independent review: Codex reviewed `522dbca` and returned **FAIL** ([report](reviews/FOUNDATION_001_REVIEW_CODEX.md), preserved unchanged; [evidence](reviews/FOUNDATION_001_REVIEW_CODEX_EVIDENCE.md)).

FOUNDATION-001-FIX-001 ([task](handoffs/FOUNDATION_001_FIX_001_PROMPT.md), [disposition](FOUNDATION_001_REVIEW_DISPOSITION.md)), Claude Code, committed with owner authorisation:
- F-01/F-03: login revalidates the user row under `FOR SHARE` in its issuance transaction, after Argon2. The lock order is warehouse → users (by username) → sessions, and every revocation uses `statement_timestamp()` ([D-031](DECISIONS.md), accepted by the owner).
- F-02: previous-session revocation, new-session insert and response body share one transaction. The cookie is set only after commit.
- F-04: added `infra/db/provision-managed.sql` (non-superuser `CREATEROLE` administrator), the read-only `infra/db/verify-provisioning.sql` and the `pnpm test:provisioning` simulation (also a CI step). `provision.sql` stays superuser-only, and the README hosted steps are corrected ([D-032](DECISIONS.md), provisionally accepted by the owner pending actual hosted validation).
- Regression coverage:
  - IT-F09 (6 real-PostgreSQL tests): 5 of 6 fail on the original source and all 6 pass after the fix.
  - Codex's adversarial file: 4/3 before, 7/0 after.
  - Lock-order mutation: deadlocks as expected.
  - Suites: 33 unit, 62 integration and 4 E2E tests pass; the provisioning simulation passes 100 checks.
- The owner accepted the documented remaining risks without further FOUNDATION-001 implementation. After the updated CI and Codex's revalidation passed, the owner accepted D-029 and D-030 and merged PR #1 (2026-12-14).

FOUNDATION-002 ([task](handoffs/FOUNDATION_002_PROMPT.md)), Claude Code, committed with owner authorisation. Conventions in [D-033](DECISIONS.md) (accepted, subject to the replay and authorization contracts):
- Kernel `apps/api/src/modules/operations/run-command.ts` (`createCommandRunner`):
  - one READ COMMITTED transaction per command, with a local 5 s `lock_timeout`;
  - lock order warehouse `FOR UPDATE` → user `FOR SHARE` → session check, then membership;
  - operation lookup before any state or role check. Same command, target and canonical payload hash replays the stored result; any difference gives 409 `IDEMPOTENCY_CONFLICT`;
  - the handler gets only the transaction's `EntityManager`, plus the locked warehouse, the actor's role, `now` and `businessDate` from the injected clock read after the lock, and `audit()`;
  - the operation row is inserted last, with outcome APPLIED or HELD;
  - lock timeouts and deadlocks give a retryable 503. A thrown error rolls back and records nothing.
- `GET /api/v1/warehouses/:warehouseId/operations/:key`: the caller's own stored result. `readIdempotencyKey` for command routes. `src/time.ts` has `Clock`, `localDate` and `addDays`. Shared `commandResponseSchema`.
- Migration `CommandKernel1797206400000`:
  - adds `operations.outcome` and format/status checks;
  - makes the audit → operation FK deferred, so the append-only operation row can be written once and last;
  - leaves runtime grants unchanged.
- Tests:
  - 38 unit tests;
  - 38 real-PostgreSQL integration tests (IT-K01–K05) through test-only probe commands in a disposable schema;
  - four mutation checks, each caught.

  Integration global setup now rebuilds the `wms_test` schema each run.

FOUNDATION-002 review: Codex returned **PASS** on `93893a7` ([report](reviews/FOUNDATION_002_REVIEW_CODEX.md), preserved unchanged; its review-only probes stay outside the repository). The owner reports that both CI checks passed, D-033 is accepted, and PR #2 is merged as `525bf67`. Codex's non-blocking INV-CORE obligations (deferred operation FKs, audit and conservation evidence, `ctx.now`/`businessDate` for expiry) are addressed in INV-CORE.

INV-CORE ([task](handoffs/INV_CORE_PROMPT.md)), Claude Code, committed with owner authorisation. Contracts in [INV_CORE_CONTRACTS.md](INV_CORE_CONTRACTS.md); conventions in [D-034](DECISIONS.md) (provisionally accepted); owner policies in [D-035](DECISIONS.md):
- Migration `InventoryCore1797292800000` adds 10 tables:
  - master data: `zones`, `locations`, `skus`, `sku_identifiers`;
  - inventory: `lots` (immutable receipt layers), `inventory_balances`, `inventory_movements` (append-only ledger);
  - commitment and claim state: `commitments`, `tasks`, `exceptions`.

  Every reference is warehouse-scoped (composite FKs), and operation FKs are deferred. Balance identity is NULLS NOT DISTINCT. Stock changes only through movements, which a SECURITY DEFINER trigger applies; the runtime role cannot update balances. Commitment custody (F = Σ custody balances) is checked at COMMIT. The provisioning verifier covers the new grants and triggers.
- Master data (`modules/catalog`): zone, location and SKU create/update commands through the kernel, with `expectedVersion`. Locations carry storage compatibility, capacity, weight limit and spatial configuration. Changes that would invalidate stored or incoming stock are refused (BP-03). Scan resolution helper.
- Primitives (`modules/inventory`), for the workflow slices only, with no endpoint of their own:
  - `createReceiptLayer`, `recordMovement`, `addStock`, `removeStock` and `moveStock`;
  - `createCommitment` and `shiftCommitment`;
  - `assertSourceClaimable` and `assertBackingWithinStock`;
  - `assertPlacement` (NEW_CLAIM / CONFIRM);
  - eligibility, FEFO/FIFO and expiry on the warehouse-local business date.
- Manager-only reads (summary, balances, movements, receipt layers, locations, SKUs) each run in one `REPEATABLE READ READ ONLY` snapshot (`db/read-snapshot.ts`).
- Invariant oracle `tests/helpers/inventory-oracle.ts`, asserted after every mutating integration scenario.
- Web: manager navigation; setup screens for zones, locations and SKUs, with stale-version reload and one Idempotency-Key per pending submission (in memory); read-only Inventory page. No worker screen: the slice needs none. An edit keeps the version it started from: a background refresh shows a newer-version notice but never resets the form or turns a stale save into an overwrite (`useEditBaseline`).
- D-035 compliance (owner policies):
  - eligibility reasons LOCATION_BLOCKED and MISSING_METADATA;
  - layer provenance (`lots.origin`, `discovered_at`; receipt age unknown only for adjustment layers), ordered after known-age layers;
  - `createAdjustmentLayer`;
  - `identifyUnidentified` (manager-only, atomic, exact arrival time, RESTRICTED custody), with database guards.
- Tests: IT-C01, IT-I01–I11, a migration rollback test, E2E-I and unit additions. Results: 132 unit, 146 integration, 7 E2E and 100 provisioning checks pass; lint, typecheck and build pass. Details in TEST_PLAN.
- No direct stock-editing endpoint exists. Stock enters only through workflow slices (INBOUND, RESERVE-ADJUST) via the primitives.

INBOUND takeover (2026-12-14): preserved Claude's migration, API, contracts, manager/worker screens, scan fields and existing tests. Completed source freeze/blocked-source checks, source-linked task discrepancies and persistent worker unexpected-intake recovery. Added six adjustment-compatibility regressions and extended the browser flow. No new policy/architecture decision or frozen-primitive edits; see [handoff](INBOUND_CONTRACTS.md) for API, evidence and limits.

## Next actions
1. Publish the owner-authorized INBOUND candidate on the existing branch and open its PR to main; inspect CI and obtain independent validation. Do not merge either INBOUND or RESERVE-ADJUST.
2. Obtain independent review of the final candidate (Codex participated in implementation, so this work is not an independent review).
3. Integrate INBOUND and RESERVE-ADJUST PR #4 with the shared registration merges in [INBOUND_CONTRACTS](INBOUND_CONTRACTS.md), then validate the combined application. PR #4 CI passed per owner; its branch was not modified.
4. Continue OUTBOUND/RECOVERY against the frozen inventory and task contracts after integration.
5. Remove the merged `../wms-foundation-001` and `../wms-foundation-002` worktrees (AGENTS §10).
6. Hosted smoke test once the owner supplies Railway/Supabase access through secure environment settings. Cover:
   - provisioning: run `provision-managed.sql`, `db:migrate` and `verify-provisioning.sql` as the real administrator, and review the advisories;
   - database: PG major, TLS verification, direct/session-pooler connectivity;
   - application: HTTPS health and login, anon Data API denied, `TRUST_PROXY` hop count;
   - actual costs and limits.
7. Promote D-032 once actual hosted validation passes.

## Risks / blockers
- **Hosted environment blocked**: no Railway/Supabase credentials or authorization; nothing deployed or created. Supabase PG major (docs indicate 17), CA/TLS handling, pooler behaviour, Data API exposure, Railway proxy hops and costs unverified. Local Docker is the fallback.
- **Review status**: INV-CORE is merged in the baseline; INBOUND is locally validated and authorized for publication; independent review and combined integration validation remain pending. Earlier decision-status records have not been silently promoted.
- **D-035 readings to confirm** ([contracts §11](INV_CORE_CONTRACTS.md)):
  - batch-only SKUs still need their batch on adjustment layers;
  - verified-expiry layers of unknown age are eligible, after known-age layers of the same expiry;
  - identification needs full BP-11 metadata.
- **Consuming-slice obligations (D-035)**: INBOUND now implements manager identification and blocks normal QC/putaway on frozen or blocked sources. RESERVE-ADJUST PR #4 is published with passing CI per owner; combined integration remains pending. Outbound/recovery must preserve commitment reconciliation.
- **INV-CORE limitations**:
  - A deferred check that fails at COMMIT (custody, operation FK) returns a generic 500, not a business error. Only a programming error in a workflow handler can reach it, and nothing is recorded.
  - Inventory primitives are proven through test-only commands; each workflow slice proves AT-14/16 for its own endpoints.
  - There are no membership or role-change commands yet.
  - Worker reads arrive with the task slices.

### Deferred from FOUNDATION-002 (reported limitations; owner did not expand the task)
| Limitation | Deferred to |
|---|---|
| AT-14 and AT-16 are proven only at kernel level, with test-only commands | **Partly done in INV-CORE**: proven for the zone, location and SKU commands (IT-C01). Each workflow slice proves them for its own commands |
| No read-only REPEATABLE READ snapshot helper (ARCHITECTURE §4 reads) | **Done in INV-CORE** (`db/read-snapshot.ts`, IT-I09) |
| No `Retry-After` header on the retryable 503 (the message says to retry with the same key) | Not scheduled. Add it only if a client needs it |
| Client persistence of pending key and payload across reload, and retry of the confirmation only (ARCHITECTURE §4) | INV-CORE keeps the key in memory until the request settles, so it survives retries but not a reload. RESERVE-ADJUST now persists physical adjustment confirmations across reload; worker task persistence remains INBOUND |
| FOUNDATION-001 CI and Codex revalidation results are owner-reported, not read by Claude Code | No action needed; recorded as owner-reported in TEST_PLAN §8 |
| Hosted validation blocked (D-032 provisional) | Hosted smoke test, once access is provided |
- **Managed provisioning is simulated only**:
  - Supabase's actual roles, default privileges and pooler are not modelled. Nor is whether its administrator can grant on the project database, or whether it logs DDL statements that contain passwords.
- **Login lock wait**: login sets no lock timeout, so it waits while a user row is locked. The kernel's lock-timeout → 503 mapping applies only to commands; auth is unchanged (D-031, no auth hardening in FOUNDATION-002).
- High schedule risk: remaining P0 workflow slices still require integration and validation. Unknown-age adjustment policy is resolved by accepted D-035 and implemented in RESERVE-ADJUST. Abnormal incomplete actual departure still needs owner resolution before affected implementation. Safety/scanner hardware not validated. Preserve P0; no fabricated tests or compliance.
- Toolchain: Node 26 is now also LTS; Node 24 kept per architecture. pnpm 11/12, TypeScript 7 and other newer majors deliberately not adopted (D-029).

## Milestone B — RESERVE-ADJUST (Codex)
Base `669eac3` (merged INV-CORE), isolated worktree `/private/tmp/wms-reserve-adjust`, branch `codex/reserve-adjust`. Implementation and local validation complete; handoff accepted for independent review. Owner authorized candidate publication on 2026-12-14; independent review and merge remain pending.

- Manager order creation/editing; atomic repeated-SKU FEFO/FIFO allocation; committed shortage holds; storage expiry revalidation; complete replacement with immutable lineage.
- Authorized physical gains/losses, stale balance protection, cost snapshots, oldest-reservation preservation, truthful F→D loss, task invalidation/frozen uncertainty and verified exception closure. Manager screens include explicit retry across lost physical confirmations.
- Frozen inventory and inbound/task implementation unchanged. Existing inventory tests received only owner-approved real order-line fixture changes. Shared files contain required registrations and test setup.
- Handoff and integration obligations: [RESERVE_ADJUST_CONTRACTS](RESERVE_ADJUST_CONTRACTS.md). Actual validation: [TEST_PLAN §8](TEST_PLAN.md). Hosted validation and independent review remain separate.
