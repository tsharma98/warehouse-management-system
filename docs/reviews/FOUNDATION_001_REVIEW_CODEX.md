# FOUNDATION-001 independent implementation validation

**Verdict: FAIL.** The supplied test totals were independently reproduced, but additional real-PostgreSQL adversarial tests expose an old-credential/session-issuance race, non-atomic session replacement and a concurrent seed-reset failure. Hosted provisioning also needs a corrected, verified recipe.

## Baseline, scope and isolation

- Candidate fetched from `origin/claude/foundation-001`: **522dbca7616464117efdbe724e8d7797af0e0929**.
- Approved comparison baseline: **40538b3c19d23254c6658fa514b418543fdb815a**.
- Reviewed the complete 102-file implementation change (8,086 additions, 17 deletions), including application, migrations/provisioning, dependency manifests/lockfile, tests, CI and documentation.
- Read AGENTS.md and the validation/foundation handoffs; checked the accepted architecture, requirements, decisions, implementation plan and acceptance criteria. D-029/D-030 remain provisionally accepted, not promoted by this review.
- Main checkout remained on 40538b3 and clean. Review worktree: `/private/tmp/wms-codex-foundation-validation`, branch `codex/foundation-001-validation`.
- Docker project `codexfoundation001review`; container `codexfoundation001review-db-1`; separate volume `codexfoundation001review_wms_db_data`; PostgreSQL bound to `127.0.0.1:55439`.
- Disposable databases: `codex_foundation_test`, `codex_foundation_e2e`, `codex_foundation_migrate_test`, `codex_foundation_hosted_test`. Review servers used ports 33179 and 33180. Random credentials were supplied in a private, ignored .env; that file is not included here.
- Claude's `wms-db-1` on port 5432 was inspected only through Docker metadata. It was never stopped, reset, queried, migrated or seeded by this review.
- No application implementation, approved requirements or architecture was modified. Temporary review files are preserved separately under `temporary-tests/` and `probes/`.

## Findings

No Critical finding was identified. One High and three Medium findings remain.

### F-01 — High: obsolete credentials can issue a usable session after password reset

**Files:** `apps/api/src/modules/auth/auth.service.ts:39` and `:48`; related reset writes in `apps/api/src/db/seed.ts:72` and `:82`.

**Contract:** FOUNDATION-001 authentication/session lifecycle; D-017/D-030; NFR-004 security intent. Resetting seeded credentials revokes prior sessions, so issuance must serialize with that security-state change.

**Reproduction:**

1. Use a separate PostgreSQL connection to lock the manager's user row with `SELECT ... FOR UPDATE`.
2. Start a correct old-password login. Its nonlocking user read and password verification succeed; the actual session INSERT waits on the foreign-key/user-row lock.
3. In the lock-holding transaction, replace the password hash and revoke existing sessions; commit.
4. Allow the pending INSERT to finish, then use its returned cookie on `/api/v1/auth/me`.

**Actual:** old-password login **200**; subsequent `/me` **200**, even though password reset/revocation committed before session issuance. The final reproduction uses actual PostgreSQL locks and queries, with no mocked authentication or database results.

**Expected:** reject obsolete verified credentials or serialize issuance before reset such that reset revokes the resulting session.

**Recommended fix:** after hashing/verification outside a transaction, lock and re-read the current user inside a short issuance transaction; check active state and that the verified hash/credential version still matches. Coordinate this user-row lock with reset/revocation. Insert the session only after that revalidation. Do not hold database locks while computing Argon2.

### F-02 — Medium: failed browser-session replacement leaves committed session state

**Files:** `apps/api/src/modules/auth/auth.routes.ts:22`, `:28`; `apps/api/src/modules/auth/auth.service.ts:48`.

**Contract:** NFR-001 atomic mutation intent and D-030 browser-session replacement.

**Reproduction:** sign in once; install a review-only database trigger that rejects UPDATE on `user_sessions`; sign in again with the first cookie; remove the trigger; count live sessions.

**Actual:** replacement returns **500**, but **two live sessions** remain. The new INSERT commits before the old session's revocation fails. The second token is not issued to the browser in this particular fault scenario, but a failed request still leaves an orphan live session.

**Expected:** failure leaves the original single session and no newly committed session.

**Recommended fix:** make creation and previous-session revocation one transaction, and emit the cookie only after successful commit. Include response-building queries in the failure/commit design so a later query failure cannot leave an unexplained successful mutation behind a 500.

### F-03 — Medium: seed reset can fail because revocation uses transaction-start time

**Files:** `apps/api/src/db/seed.ts:57` and `:82`; constraint `apps/api/migrations/1797120000000-FoundationSchema.ts:61`.

**Reproduction:**

1. Lock the existing warehouse row in another connection.
2. Start the production `seedDemoData` routine; its transaction begins, then blocks on the warehouse upsert.
3. While it waits, complete a manager login, creating a session later than the seed transaction's start.
4. Release the warehouse lock so the reset proceeds to session revocation.

**Actual:** reset fails with **23514**, constraint **user_sessions_revoked_ck**. `now()` is the reset transaction's earlier start time, so `revoked_at < created_at` for the newly issued session. The transaction rolls back rather than completing the password/session reset.

**Expected:** reset commits and revokes the relevant sessions without violating the timestamp invariant.

**Recommended fix:** use a revocation timestamp evaluated at the revocation statement/execution time, such as `statement_timestamp()` or `clock_timestamp()`, together with the serialization fix in F-01. Retain the timestamp constraint and this concurrency regression test.

### F-04 — Medium: hosted provisioning instructions retain superuser-only ALTER attributes

**Files:** `README.md:83`; `infra/db/provision.sql:20` and `:22`.

The README instructs a Supabase operator to follow the provisioning SQL while omitting CREATE DATABASE. That still leaves `ALTER ROLE ... NOSUPERUSER ... NOBYPASSRLS`.

**Reproduction:** on isolated PostgreSQL 17.12, create a NOSUPERUSER admin with CREATEROLE, let it create a role, and run the provision-style ALTER. Separately test the individual attributes.

**Actual:** **42501**. In particular, `ALTER ROLE ... NOSUPERUSER` reports: `Only roles with the SUPERUSER attribute may change the SUPERUSER attribute.` The NOBYPASSRLS change also requires its corresponding privilege. Creating a fresh role with the restrictive attributes directly succeeded in the same simulation.

**Expected:** a complete hosted recipe that works with the actual managed administrator, without requiring unavailable superuser privileges or granting them to runtime.

**Recommended fix:** provide separate managed-host provisioning SQL: create new roles with LOGIN/password and restrictive defaults/options; avoid unnecessary privileged ALTER attribute statements; explicitly verify existing role attributes and memberships; grant only the required database/schema privileges. Audit PUBLIC/inherited privileges in the real project rather than assuming the local database ACL model is identical.

**Limit:** this is a standard PostgreSQL managed-admin simulation, not an actual Supabase execution. Supabase documents that its default postgres user is not a superuser: https://supabase.com/docs/guides/database/postgres/roles-superuser . Any provider-specific extension to these permissions remains unverified.

## Independently executed results

Commands ran in the isolated worktree. pnpm invocations used Node **24.24.0** and pnpm **10.34.10**, with the review-only `.review/pnpm` wrapper selecting the existing Node 24 installation and invoking Corepack. Initial shell default Node was 20.20.0 and was not used for acceptance results.

| Command/check | Actual result |
|---|---|
| `git fetch origin claude/foundation-001` | Fetched successfully; candidate SHA above |
| `git worktree add /private/tmp/wms-codex-foundation-validation -b codex/foundation-001-validation origin/claude/foundation-001` | Created separate review worktree |
| `corepack pnpm install --frozen-lockfile` under Node 24 PATH | Pass; new worktree had no node_modules, 344 packages installed, existing package cache reused; lockfile unchanged |
| `pnpm lint` | Pass, exit 0 |
| `pnpm typecheck` | Pass, exit 0 |
| `pnpm build` | Pass, exit 0; contracts/API and actual SPA built |
| `pnpm test` | **33 passed, 0 failed**: contracts 11, API 15, web 7 |
| `pnpm db:migrate` | Empty review DB: one migration applied |
| `pnpm db:migrate` immediately again | No pending migrations, applied `[]` |
| `pnpm test:integration` before adding review tests | **56 passed, 0 failed**, eight original files, real PostgreSQL |
| `pnpm exec playwright test -c tests/e2e/review.playwright.config.ts` | **4 passed, 0 failed**; original specs unchanged, only review port override |
| `pnpm --filter @wms/api exec vitest run -c vitest.integration.config.ts tests/integration/codex-adversarial.int.test.ts` | Final run: **4 passed, 3 failed**; failures F-01/F-02/F-03 |
| `pnpm exec node .review/database-probes.mjs` | Non-owner migration/API-role ACL simulation passed; apply/seed/down/up passed; provision-style non-superuser ALTER failed 42501 |
| `pnpm exec node .review/managed-role-details.mjs` | Isolated individual ALTER failures confirmed; restrictive CREATE ROLE alternative succeeded; server identified as PostgreSQL 17.12 |
| `pnpm exec node .review/outage.mjs` | Baseline /me 200; stop only review DB: health 503 and /me 503; restart: same session /me 200 |
| `pnpm audit --json` | Exit 0, advisory counts all zero; 421 dependencies reported by audit |
| `pnpm list -r --depth 0 --json` | Installed direct package versions inspected against pins |
| `git diff --check 40538b3 HEAD` | Pass, exit 0 |
| Static credential-pattern and SPA-secret scan | 102 candidate files scanned; no matching credential patterns; no review env database URL/password in built SPA; .env not tracked; 417 SHA-512 integrity entries; lockfile unchanged |
| `git status --short` in main checkout | Clean |

Initial sandbox-restricted fetch/install/tsx IPC and registry operations were retried with the required approval. Their initial infrastructure errors were not counted as candidate failures. The temporary database-probe script initially had an ambiguous parameter type; after adding an explicit text cast, its successful run above was recorded. No application fix was involved.

The first temporary adversarial version used a scheduling barrier and found two failures (4 passed/2 failed). It was replaced with real database-lock barriers and extended with F-03; the final authoritative temporary result is 4 passed/3 failed, not the sum of both runs.

## Additional controls independently exercised

- Invalid/malformed/expired/revoked sessions, password failure parity, user deactivation, normal browser re-login revocation, token hashing and production cookie flags: supplied tests passed.
- Worker denial, cross-warehouse manager denial, membership revocation and role change on existing sessions: supplied tests passed.
- Foreign/missing/null origins, disallowed logout, no permissive CORS, rate limits, forwarded-IP handling: supplied tests passed. Review tests also confirmed case/trailing-slash route variants preserve Origin enforcement.
- SQL-shaped usernames and JSON-shaped/forged cookies did not authenticate. Oversized bodies returned 413; unsupported form bodies returned 400, with no issued sessions in that fixture.
- Runtime SET ROLE, granting itself migrator membership, CREATEROLE, replication-trigger bypass, changing history ownership and TRUNCATE operations were denied with 42501.
- Runtime history UPDATE/DELETE/TRUNCATE restrictions and ordinary owner UPDATE/DELETE trigger enforcement passed. A trusted migration owner can still perform DDL/destructive rollback; these protections do not make history immutable against an administrator who controls schema objects.
- Non-superuser, non-database-owner migration succeeded with CREATE on the database. Pre-existing anon/authenticated/service_role roles and permissive default table grants were included; migration revoked their tested schema/table privileges.
- DATE round-trip tests actually ran for UTC and Asia/Kolkata. SPA fallback, static assets and API JSON 404 tests passed.

## Test quality and uncovered acceptance

The supplied tests are executable and have meaningful database assertions; the reported 33/56/4 totals are reproduced. They do not cover F-01/F-02/F-03, and their all-green result is insufficient for security approval.

The final temporary review suite deliberately asserts the secure/atomic expected behavior; its three failures are genuine reproduced candidate defects, not tests rewritten to accept those defects. Its four passing controls remain separate from the supplied test totals.

Unverified acceptance and limitations:

1. **Actual GitHub Actions:** not verified. `gh run list ...` could not run because gh is absent. An approved `curl -fsSL --max-time 20 'https://api.github.com/repos/tsharma98/warehouse-management-system/actions/runs?branch=claude%2Ffoundation-001&per_page=5'` returned HTTP 403. No CI pass or failure is claimed. Pinned action revisions and fresh Linux native-dependency execution were not proven by a CI run.
2. **Actual hosted smoke:** not run; no authorized Railway/Supabase environment or credentials supplied. No resources were deployed or paid resources created.
3. Still unverified on the real deployment: provider PG version, verified TLS/CA and hostname handling, direct/session-pooler connectivity, provider role memberships/PUBLIC privileges, schema exposure/Data API denial, HTTPS health/login/logout, real trusted-proxy topology, Node/runtime/build support, costs/limits.
4. Local production-mode E2E on localhost checks flags and serving behavior; it is not evidence of real HTTPS, HSTS enforcement, provider TLS or proxy correctness.
5. Rollback was executed on a seeded disposable DB. It works structurally but drops all six foundation data tables; it is not a data-preserving production rollback. A forward-fix/backup recovery procedure is needed before deploying real data.
6. Secret checks were pattern-based plus a scan for the actual review env values in the SPA. They are not a proof of the absence of every possible secret format or historical leak.
7. Business AT-01–24, inventory consistency, command idempotency and warehouse-lock mutation concurrency belong to later slices and are not claimed as validated here.

## D-029 assessment

The pinned combination is **locally validated**: clean frozen installation, unchanged lockfile, lint/type/build, native Argon2, 33 unit, 56 PostgreSQL integration and four Chromium E2E tests all passed on Node 24.24.0. Audit reported no known advisories. No local dependency incompatibility was identified.

Keep provisional status until actual CI and hosted smoke satisfy their existing conditions. Local success does not establish Linux/hosting compatibility or the actual Supabase version. No dependency upgrade or architecture change was made by this review.

## D-030 assessment

The basic session-token, hash-at-rest, Origin, backend role/membership, private-schema and runtime append-only mechanisms have positive local evidence. The permission model itself works in the non-owner migration/API-role simulation. Supabase custom roles/schemas are consistent with the intended direction, but its actual grants and exposure settings still need inspection:

- https://supabase.com/docs/guides/database/postgres/roles
- https://supabase.com/docs/guides/api/using-custom-schemas
- https://supabase.com/kb/troubleshooting/custom-role-inherits-privileges-that-were-not-explicitly-granted-ddaa1c

**Do not promote D-030 to Accepted as implemented:** address F-01/F-02/F-03 and correct/verify F-04. This review adopts no new product policy or architecture decision.

## Deployment blockers and next validation

Fix the High session issuance race and the Medium session/reset defects; add regression tests preserving real separate-connection ordering and rollback assertions. Correct the managed-host provisioning recipe. Then rerun affected suites and verify the actual candidate's CI and authorized hosted smoke.

There is no authorization to deploy or merge from this report. The final verdict remains **FAIL** even though all original 93 tests passed.

## Evidence and changes

- `candidate/`: immutable copies of the 102 reviewed candidate files, taken via git show at the candidate SHA.
- `candidate.diff`: complete approved-baseline-to-candidate diff.
- `temporary-tests/`: added adversarial tests and isolated Playwright config only; not application changes.
- `probes/`: temporary DB/outage scripts, isolated Compose override, and actual persisted JSON/log evidence. No .env or passwords included.
- `observed-results.json`: summary of actual observed tool results.

No commit, push, merge, application fix or approved-document change was performed.

Cleanup was independently confirmed: `docker compose --project-name codexfoundation001review --env-file .env -f docker-compose.yml -f .review/compose.override.yml down --volumes` removed only the review container/network/volume; `git worktree remove --force /private/tmp/wms-codex-foundation-validation` removed the isolated worktree, its ignored credentials and dependencies after this evidence was preserved. The local no-change review branch reference remains. `lsof -nP -iTCP:33179 -iTCP:33180 -sTCP:LISTEN` returned no listeners. Final `git status --short` in main was empty and HEAD remained 40538b3c19d23254c6658fa514b418543fdb815a. `git worktree list` retained Claude's existing foundation worktree at 522dbca. Final `docker ps` showed only `wms-db-1` still running on 127.0.0.1:5432.
