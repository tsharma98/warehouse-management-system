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
| FOUNDATION-001 | Candidate `522dbca` (branch `claude/foundation-001`, PR #1, base `40538b3`), pushed with owner authorisation, **not merged**. GitHub Actions passed on `522dbca` (push and PR runs, 2026-12-13). **Independent Codex review: FAIL** (2026-12-14), with F-01 High and F-02–F-04 Medium ([report](reviews/FOUNDATION_001_REVIEW_CODEX.md)) |
| FOUNDATION-001-FIX-001 | **Remediation of F-01–F-04 committed and pushed** to `claude/foundation-001` (updates PR #1) with owner authorisation on 2026-12-14; **not merged**. All local checks pass (TEST_PLAN §8). F-04 validated by **simulation only**. CI on the remediated commit, independent re-validation and hosted validation **pending**. [Disposition](FOUNDATION_001_REVIEW_DISPOSITION.md) |
| Application | Foundation only: workspace, Express API, React shell, private-schema migrations, DB sessions, health, test harness. No inventory business logic |

## Completed
Product definition and architecture accepted; DOC-004 integrated the accepted [ARCHITECTURE](ARCHITECTURE.md), D-013–028, [REQUIREMENTS](REQUIREMENTS.md) §8, [IMPLEMENTATION_PLAN](IMPLEMENTATION_PLAN.md), [handoff](MILESTONE_04_HANDOFF.md), [review disposition](ARCHITECTURE_REVIEW_DISPOSITION.md); original reviews in [reviews/](reviews/), task prompts in [handoffs/](handoffs/).

FOUNDATION-001 ([task](handoffs/FOUNDATION_001_PROMPT.md)), Claude Code:
- pnpm monorepo `apps/api`, `apps/web`, `packages/contracts`; strict TypeScript; Node 24.24.0 and pnpm 10.34.10 pinned with lockfile ([D-029](DECISIONS.md), provisionally accepted).
- Express app/server split; shared Zod contracts and error envelope; request ids; JSON 404 for unknown API routes; built SPA served same-origin with client-route fallback.
- TypeORM + pg on private schema `wms`; one explicit migration (no synchronize): `warehouses`, `users`, `user_sessions`, `warehouse_memberships`, `operations`, `audit_events`. Separate migration owner `wms_migrator` and least-privilege runtime `wms_runtime`; history append-only via grants plus triggers; DATE kept as `YYYY-MM-DD`.
- Auth: login/logout/me, Argon2id, 256-bit token stored only as SHA-256, DB-clock expiry, revocation, generic failures, failed-login rate limit, HttpOnly SameSite=Lax cookie (Secure in production), opt-in trusted proxy, exact-Origin CSRF check, server-side role check (manager-only `GET /api/v1/warehouses/:id`).
- React sign-in routing by role to protected manager (desktop) and worker (mobile) shells.
- Docker Compose PostgreSQL 17.12 with role provisioning, `.env.example` placeholders, env-driven synthetic seed (no inventory), Playwright, GitHub Actions with a real PostgreSQL service.
- Actual results: [TEST_PLAN](TEST_PLAN.md) §8. Setup: [README](../README.md). Implementation choices: D-029, D-030, provisionally accepted by the owner pending independent validation.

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
- D-029 and D-030 remain **provisionally accepted** until updated CI and independent validation pass. The owner accepted the documented remaining risks without further FOUNDATION-001 implementation.

## Next actions
1. Codex independently re-validates the remediated commit against F-01–F-04 (AGENTS §9), including IT-F09 and `pnpm test:provisioning`. Findings are recorded, not self-approved.
2. Record the GitHub Actions result for the remediated commit, including the new provisioning step, in TEST_PLAN §8.
3. Hosted smoke test once the owner supplies Railway/Supabase access through secure environment settings. Cover:
   - provisioning: run `provision-managed.sql`, `db:migrate` and `verify-provisioning.sql` as the real administrator, and review the advisories;
   - database: PG major, TLS verification, direct/session-pooler connectivity;
   - application: HTTPS health and login, anon Data API denied, `TRUST_PROXY` hop count;
   - actual costs and limits.
4. Owner decides on merging into `main`. Promote D-029/D-030 once updated CI and independent validation pass, and D-032 once actual hosted validation passes.
5. FOUNDATION-002 command kernel (runCommand transaction, warehouse lock, idempotency on `wms.operations`, audit, injected clock, lock-timeout/deadlock → 503), then INV-CORE and later slices per IMPLEMENTATION_PLAN. Not started; it begins only on owner instruction.

## Risks / blockers
- **Hosted environment blocked**: no Railway/Supabase credentials or authorization; nothing deployed or created. Supabase PG major (docs indicate 17), CA/TLS handling, pooler behaviour, Data API exposure, Railway proxy hops and costs unverified. Local Docker is the fallback.
- **Review status**: `522dbca` failed independent review. The FIX-001 remediation is committed but not yet re-validated, so the candidate must not be merged.
- **CI**: passed on `522dbca` (ubuntu-24.04). Not yet run on the remediation; the new provisioning step has never run in CI.
- **Managed provisioning is simulated only**:
  - Supabase's actual roles, default privileges and pooler are not modelled. Nor is whether its administrator can grant on the project database, or whether it logs DDL statements that contain passwords.
- **Login lock wait**: login sets no lock timeout yet, so it waits while a user row is locked. The lock-timeout → 503 policy belongs to the FOUNDATION-002 command kernel.
- High schedule risk: all P0 business slices remain. Unknown-age adjustments and abnormal incomplete actual departure still need owner resolution before affected implementation. Safety/scanner hardware not validated. Preserve P0; no fabricated tests or compliance.
- Toolchain: Node 26 is now also LTS; Node 24 kept per architecture. pnpm 11/12, TypeScript 7 and other newer majors deliberately not adopted (D-029).
