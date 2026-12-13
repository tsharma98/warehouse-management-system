# Progress

_Last updated: 2026-12-13 · Target Dec 15 · Deadline Dec 16_

| Area | State |
|---|---|
| INIT-001 | abe3d0b |
| Milestone 01 | Committed/pushed 4e8f3d3 |
| Milestone 02 | Committed/pushed ffacf68 |
| Milestone 03 | Approved, committed and pushed at dcea84d62e611f157501e71f31b32fb2e745c57b (owner verified; remote main confirmed by `git ls-remote` during DOC-004) |
| Domain | Modules 01–05 complete, five exercises, 42 candidate rules; 06–10 pending, targeted parallel learning |
| Milestone 04 / DOC-004 | Owner-approved D-013–028, BP-01–32, groups A–G; two independent design reviews. DOC-004 is **committed and pushed**: on 2026-12-13 Claude Code verified with `git fetch` and `git ls-remote origin refs/heads/main` that remote `main` = local `main` = `40538b3c19d23254c6658fa514b418543fdb815a`. The earlier "not pushed" entry was stale. Local branch `claude/doc-004` points at the same commit (merged) |
| FOUNDATION-001 | **Implementation complete locally**: all local acceptance tests pass (TEST_PLAN §8). Candidate commit on branch `claude/foundation-001` (base `40538b3`), pushed to origin with owner authorization on 2026-12-13; **not merged to `main`**. Independent Codex review **pending**. GitHub Actions CI **pending** (first run triggered by the branch push; result not yet recorded). Hosted validation **pending**: no Railway/Supabase access provided |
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

## Next actions
1. Codex independently reviews the `claude/foundation-001` candidate commit and D-029/D-030 (AGENTS §9); findings recorded, not self-approved.
2. Record the first actual GitHub Actions result for the branch in TEST_PLAN §8; fix any CI-only failure on the same branch.
3. Owner decides on merging into `main` after review and CI; promote D-029/D-030 to Accepted or revise them.
4. Hosted smoke test once the owner supplies Railway/Supabase access via secure environment settings: PG major, TLS verification, direct/session-pooler connectivity, role provisioning, migrations, HTTPS health/login, anon Data API denied, `TRUST_PROXY` hop count, actual costs/limits.
5. FOUNDATION-002 command kernel (runCommand transaction, warehouse lock, idempotency on `wms.operations`, audit, injected clock, lock-timeout/deadlock → 503), then INV-CORE and later slices per IMPLEMENTATION_PLAN. Not started; begins only on owner instruction.

## Risks / blockers
- **Hosted environment blocked**: no Railway/Supabase credentials or authorization; nothing deployed or created. Supabase PG major (docs indicate 17), CA/TLS handling, pooler behaviour, Data API exposure, Railway proxy hops and costs unverified. Local Docker is the fallback.
- **CI pending**: no GitHub Actions result recorded yet; the workflow has only been parsed locally. CI-only differences (fresh Ubuntu runner, service container networking, Playwright system dependencies) are untested.
- High schedule risk: all P0 business slices remain. Unknown-age adjustments and abnormal incomplete actual departure still need owner resolution before affected implementation. Safety/scanner hardware not validated. Preserve P0; no fabricated tests or compliance.
- Toolchain: Node 26 is now also LTS; Node 24 kept per architecture. pnpm 11/12, TypeScript 7 and other newer majors deliberately not adopted (D-029).
