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
| FOUNDATION-002 | Command kernel on `claude/foundation-002` (worktree `../wms-foundation-002`, base `c83dbcf`): **committed and pushed** with owner authorisation on 2026-12-14, for a PR to `main`; **not merged**. All local checks pass (TEST_PLAN §8). D-033 accepted by the owner, subject to the replay and authorization contracts. Independent review and CI on the branch **pending** |
| Application | Foundation: workspace, Express API, React shell, private-schema migrations, DB sessions, health, test harness, transactional command kernel with idempotent replay. No inventory business logic |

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

## Next actions
1. Record the GitHub Actions result for the FOUNDATION-002 branch in TEST_PLAN §8.
2. Codex independently reviews FOUNDATION-002 against D-023–D-026, ARCHITECTURE §4 and D-033, including IT-K01–K05 and the mutation evidence (AGENTS §9). Findings are recorded, not self-approved. The owner decides on merging.
3. Remove the merged `../wms-foundation-001` worktree (AGENTS §10). Its test setup predates the schema rebuild, so it cannot run against the now-migrated shared `wms_test`.
4. INV-CORE on the kernel (IMPLEMENTATION_PLAN). Every business command goes through `createCommandRunner` and writes only through `ctx.manager`. History tables that reference `operations` use deferred FKs. Membership and role changes become kernel commands.
5. Hosted smoke test once the owner supplies Railway/Supabase access through secure environment settings. Cover:
   - provisioning: run `provision-managed.sql`, `db:migrate` and `verify-provisioning.sql` as the real administrator, and review the advisories;
   - database: PG major, TLS verification, direct/session-pooler connectivity;
   - application: HTTPS health and login, anon Data API denied, `TRUST_PROXY` hop count;
   - actual costs and limits.
6. Promote D-032 once actual hosted validation passes.

## Risks / blockers
- **Hosted environment blocked**: no Railway/Supabase credentials or authorization; nothing deployed or created. Supabase PG major (docs indicate 17), CA/TLS handling, pooler behaviour, Data API exposure, Railway proxy hops and costs unverified. Local Docker is the fallback.
- **Review status**: FOUNDATION-002 is pushed but not yet independently reviewed or CI-validated. FOUNDATION-001 is accepted and merged.

### Deferred from FOUNDATION-002 (reported limitations; owner did not expand the task)
| Limitation | Deferred to |
|---|---|
| AT-14 and AT-16 are proven only at kernel level, with test-only commands | Every business slice, for its own commands, from INV-CORE on |
| No read-only REPEATABLE READ snapshot helper (ARCHITECTURE §4 reads) | The first slice that needs a multi-statement read, expected to be INV-CORE |
| No `Retry-After` header on the retryable 503 (the message says to retry with the same key) | Not scheduled. Add it only if a client needs it |
| Client persistence of pending key and payload across reload, and retry of the confirmation only (ARCHITECTURE §4) | The UI slices that issue commands |
| FOUNDATION-001 CI and Codex revalidation results are owner-reported, not read by Claude Code | No action needed; recorded as owner-reported in TEST_PLAN §8 |
| Hosted validation blocked (D-032 provisional) | Hosted smoke test, once access is provided |
- **Managed provisioning is simulated only**:
  - Supabase's actual roles, default privileges and pooler are not modelled. Nor is whether its administrator can grant on the project database, or whether it logs DDL statements that contain passwords.
- **Login lock wait**: login sets no lock timeout, so it waits while a user row is locked. The kernel's lock-timeout → 503 mapping applies only to commands; auth is unchanged (D-031, no auth hardening in FOUNDATION-002).
- High schedule risk: all P0 business slices remain. Unknown-age adjustments and abnormal incomplete actual departure still need owner resolution before affected implementation. Safety/scanner hardware not validated. Preserve P0; no fabricated tests or compliance.
- Toolchain: Node 26 is now also LTS; Node 24 kept per architecture. pnpm 11/12, TypeScript 7 and other newer majors deliberately not adopted (D-029).
