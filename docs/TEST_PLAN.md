# Test Plan

> **Status:** FOUNDATION-001 tests were implemented and executed locally on 2026-12-13. Codex's independent review of `522dbca` returned FAIL (F-01 to F-04, see [disposition](FOUNDATION_001_REVIEW_DISPOSITION.md)). The FIX-001 regression tests (IT-F09) and the simulated managed-host provisioning check (PV-F01) were added and executed on 2026-12-14. FOUNDATION-001 was then accepted and merged (`c83dbcf`). The FOUNDATION-002 command-kernel tests (UT-K01–K02, IT-K01–K05) were added and executed on 2026-12-14. They cover AT-14 and AT-16 at kernel level, through test-only commands. Results are in §8. Business acceptance tests AT-01–AT-24 are **not yet executed** against business commands. Record only real results in §8.

Tests trace to requirement IDs in [REQUIREMENTS.md](REQUIREMENTS.md). Tooling is chosen after architecture is accepted. Acceptance tests AT-01–AT-27 and the demo scenario are defined once, in REQUIREMENTS.md §4–5 (not duplicated here); AT-## also names EC-##.

## 1. Strategy
_Tooling (D-018, pins D-029): Vitest unit tests per package; Vitest + Supertest integration tests against an isolated real PostgreSQL 17 database (`wms_test`, serial files, truncate/reseed per test); Playwright end-to-end against the production build and `wms_e2e`; GitHub Actions with a PostgreSQL service. Levels: unit, integration (API+DB, rollback, constraints), end-to-end demo, concurrency/idempotency, security/authorization. P0 AT-01–AT-24 gate submission; AT-25–27 and P1-T## are conditional on validated P0 and are not submission gates._

## 2. Acceptance criteria traceability
| Requirement | Acceptance criterion | Test ID(s) | Status |
|---|---|---|---|
| FR-001–006, 008–013 (P0 core) | See REQUIREMENTS.md §1 and §4 | per REQUIREMENTS.md Tests column | Planned |
| FR-019–024 (P0 amendments) | AT-18–AT-24 | AT-18, 19, 21, 22, 23, 24 | Planned |
| NFR-001–006 (P0) | Atomicity, concurrency, idempotency, authz/audit, uncertainty, reproducibility | AT-16; AT-05/06/23; AT-02/13/14; AT-15; AT-09/11; AT-20 | Planned |
| NFR-001, NFR-003, NFR-004 (kernel level) | AT-14 (same key, different command/target/payload → 409) and AT-16 (failure midway → rollback) for any command run through the kernel; historical replay; actor revalidation | IT-K01–IT-K05 | Passed 2026-12-14 with test-only commands. Each business slice must still show AT-14/AT-16 for its own commands |
| FR-025–027 (P1 optional) | AT-25–AT-27 | AT-25, AT-26, AT-27 | Conditional |
| FR-007, 015, 016, 028, 029; NFR-007, 008 (P1) | Refinements below | P1-T01–P1-T07 | Conditional |
| DOC-01 | Concise source-cited comparison with access limitations, no unsupported claims | Review | Planned |

Conditional P1 tests (run only if the P1 item is implemented; refine existing approved P1 intent, add no scope):
| ID | Covers | Expected |
|---|---|---|
| P1-T01 | FR-007 | Replenishment task respects pending capacity; dependent pick waits and is not double-served. |
| P1-T02 | FR-015 | Automated replenishment triggers deterministically and cannot overcommit capacity or stock. |
| P1-T03 | FR-016 | Authorized partial shipment deducts only shipped quantity; remaining demand reconciled, not lost. |
| P1-T04 | FR-028 | Count variance requires reconciliation via authorized adjustment; no blind overwrite; commitments revalidated. |
| P1-T05 | FR-029 | Lots below configured minimum shelf life are ineligible for allocation. |
| P1-T06 | NFR-007 | Documented performance targets measured on representative data. |
| P1-T07 | NFR-008 | Monitoring/accessibility checks as defined when implemented; no offline-sync claim. |

Additional architecture-derived adversarial checks (refine approved guarantees, add no features): incoming capacity release, concurrent mixed-SKU placement, stale adjustment, cancellation/confirmation races, physical uncertainty. IDs to be assigned once architecture is accepted.

## 3. Unit tests
| ID | Target | Scenario | Expected | Status |
|---|---|---|---|---|
| UT-F01 | `packages/contracts/tests/contracts.test.ts` | ISO dates, login normalization/strictness, error envelope, role enum | Valid/invalid inputs classified correctly | Passed 2026-12-13 |
| UT-F02 | `apps/api/tests/unit/config.test.ts` | Env parsing: production requires origins + explicit TLS, `sslmode` rejected, exact origins, `TRUST_PROXY` opt-in (no `true`) | ConfigError on unsafe settings | Passed 2026-12-13 |
| UT-F03 | `apps/api/tests/unit/auth-primitives.test.ts` | Token entropy/format, SHA-256 hashing, Argon2id parameters and verify | `$argon2id$v=19$m=19456,t=2,p=1$`, random salt, malformed hash → false | Passed 2026-12-13 |
| UT-F04 | `apps/web/src/**/*.test.ts` | API client envelope/network handling; role → workspace routing | Typed ApiError; no cross-role redirect | Passed 2026-12-13 |
| UT-K01 | `apps/api/tests/unit/canonical.test.ts` (13) | Canonical JSON: key order at every depth, `undefined` omitted, array order kept; NaN, Infinity, bigint, Date, Map, functions, holes and `undefined` items rejected; SHA-256 against an independent `shasum` vector | Equal JSON documents hash equal; anything else differs or throws | Passed 2026-12-14 |
| UT-K02 | `apps/api/tests/unit/time.test.ts` (22) | `localDate` at UTC and IST midnight boundaries and New York DST, independent of process `TZ`; unknown zone rejected. `addDays` across month, year and leap days; impossible dates and fractional days rejected | Correct `YYYY-MM-DD`, or RangeError | Passed 2026-12-14 |
| UT-K03 | `packages/contracts/tests/contracts.test.ts` (+3) | `commandResponseSchema` (HELD outcome, ISO timestamp, required result); `IDEMPOTENCY_CONFLICT` error code | Valid and invalid inputs classified | Passed 2026-12-14 |

## 4. Integration tests
(API + database, transaction rollback, constraint enforcement.)
| ID | Scope | Scenario | Expected | Status |
|---|---|---|---|---|
| IT-F01–F08 | FOUNDATION-001 | See FOUNDATION-001 inventory below | | Passed 2026-12-13 |
| IT-F09 | FOUNDATION-001-FIX-001 | Session issuance, replacement and reset under concurrency (inventory below) | Review F-01–F-03 cannot recur | Passed 2026-12-14 (FIX-001 tree); 5 of 6 fail on the `522dbca` source |
| IT-K01–K05 | FOUNDATION-002 command kernel | Idempotency, atomicity, historical replay and authorization, warehouse lock and retryable conflicts, operation/audit records (inventory below) | AT-14 and AT-16 at kernel level; D-023–D-026 | Passed 2026-12-14 |
| PV-F01 | FOUNDATION-001-FIX-001 | Managed-host provisioning, **simulated** non-superuser administrator: `pnpm test:provisioning` (`infra/db/managed-sim.sh`) | Managed recipe works and is idempotent; superuser recipe refused with 42501; migrate and seed work; the verifier catches each injected violation; runtime and API roles are denied | Passed 2026-12-14 (simulation only; not a Supabase run) |

## 5. End-to-end workflows
| ID | Workflow | Steps | Expected | Status |
|---|---|---|---|---|
| E2E-F01 | Sign-in shells (`tests/e2e/auth.spec.ts`) | Manager desktop and worker phone-size sign-in, cross-role redirect, sign-out, wrong password, cookie flags | Role-specific shells; worker gets 403 from manager API; HttpOnly/Lax/Secure cookie | Passed 2026-12-13 |

## 6. Concurrency & idempotency tests
| ID | Scenario (e.g. simultaneous actors on same stock; retried request) | Expected invariant | Status |
|---|---|---|---|
| CT-001 | | | Not started |
| CT-K01 | Four concurrent requests with one key, queued behind a held warehouse lock (IT-K01) | Executes once; one `replayed: false`, three replays of the same operation; one operation and one audit row | Passed 2026-12-14 |
| CT-K02 | Two concurrent requests with one key but different payloads (IT-K01) | One 200, one 409 `IDEMPOTENCY_CONFLICT`; the stored operation matches the winner | Passed 2026-12-14 |
| CT-K03 | Four concurrent commands with different keys doing an unlocked read-modify-write (IT-K04) | Serialized by the warehouse lock: values 1–4 and final 4, no lost update. Another warehouse is not blocked | Passed 2026-12-14 |
| CT-K04 | Membership deactivated, user deactivated or sessions revoked while a command waits for the warehouse lock (IT-K03) | 403 / 401 under the lock; no execution, no clock read, nothing recorded | Passed 2026-12-14 |
| CT-K05 | Lock timeout (200 ms test setting) and a real deadlock between the kernel and a transaction locking in the opposite order (IT-K04) | 503 `SERVICE_UNAVAILABLE`, rollback, nothing recorded; the same key then executes once | Passed 2026-12-14 |
| CT-F01 | Login racing a credential reset; failed session replacement; multi-user reset racing a cross-user session replacement (IT-F09; separate connections; ordering forced by real row locks and `pg_stat_activity` lock-wait barriers, no sleeps) | No session issued from obsolete credentials; replacement all-or-nothing; reset commits and revokes; no deadlock | Passed 2026-12-14 |

## 7. Security tests
(Authentication, role-based authorization, input validation, audit trail.)
| ID | Scenario | Expected | Status |
|---|---|---|---|
| ST-F01 | Auth, CSRF, rate limit, cookie, roles, append-only grants: IT-F03–F06 | See inventory | Passed 2026-12-13 |
| ST-F02 | Session security under concurrency (IT-F09) and least-privilege provisioning on a simulated managed host (PV-F01) | See IT-F09 and PV-F01 | Passed 2026-12-14 (PV-F01 simulated only) |
| ST-K01 | Command authorization (IT-K01, IT-K03): unauthenticated, non-member, worker running a manager command, revoked membership on replay and lookup, keys scoped per actor, lookup of own operations only, append-only operation and audit rows written by the kernel | 401/403/404 as specified; no stored result is disclosed to another actor; runtime UPDATE/DELETE 42501, owner 23001 | Passed 2026-12-14 |

## FOUNDATION-001 inventory (acceptance tests from the task prompt)
| ID | File (apps/api/tests/integration) | Acceptance checks covered |
|---|---|---|
| IT-F01 | `migrations.int.test.ts` | Drop schema → migrations apply from empty → rerun returns no migrations; all tables in `wms`, none in `public`; runtime privileges exactly SELECT/INSERT(/UPDATE), no DELETE/TRUNCATE; schema owned by migrator, no PUBLIC grants, runtime has no CREATE |
| IT-F02 | `health.int.test.ts` | Real DB round trip 200; closed pool and unreachable DB → generic 503 envelope with no host/credential/driver detail; outage on `/auth/me` → 503 not 500 |
| IT-F03 | `auth.int.test.ts` | Unauthenticated `/me` 401; valid login and `/me`; token stored only as SHA-256 (no raw token in any row); logout revokes server-side and clears cookie; wrong password / unknown user / inactive user identical generic 401, no session; expired session 401; deactivated user 401; re-login revokes prior browser session; 400 validation and malformed JSON envelopes |
| IT-F04 | `security.int.test.ts` | Failed-login limit → 429 even with correct password; successes not counted; spoofed `X-Forwarded-For` ignored without trusted proxy; forwarded address used only with configured proxy; foreign-origin, missing-origin and `null`-origin mutations 403 without session; cross-origin logout refused; no CORS headers; cookie HttpOnly/SameSite=Lax/Path/Expires, Secure + HSTS only in production config; baseline security headers |
| IT-F05 | `authorization.int.test.ts` | Manager reads own warehouse 200; worker 403; manager of another warehouse 403; unauthenticated 401; invalid id 400; role change and membership deactivation take effect on the existing session |
| IT-F06 | `append-only.int.test.ts` | Runtime can INSERT/SELECT history; runtime UPDATE/DELETE/TRUNCATE on `operations`/`audit_events` → 42501; triggers reject owner UPDATE/DELETE (23001); runtime cannot DELETE identity rows, CREATE TABLE, disable triggers or DROP |
| IT-F07 | `dates.int.test.ts` | DATE round trip `YYYY-MM-DD` with Node process and DB session time zone UTC and Asia/Kolkata; leap-day arithmetic; instant → local date differs correctly between zones; timestamptz instant preserved. Mutation check: removing the DATE parser makes both cases fail |
| IT-F08 | `spa.int.test.ts` | Client routes return `index.html` (no-cache); hashed assets immutable; unknown `/api/*` GET/POST → JSON 404 envelope; missing files → JSON 404, never the SPA; no web build → JSON 404 |
| IT-F09 | `session-concurrency.int.test.ts` (FIX-001) | (1) An old-password login that waits on the user row while a reset commits returns 401 with no cookie and no live session; the new password works (Codex reproduction). (2) The same with the production seed reset: the login provably waits behind the reset, then gets 401; the original session is revoked. (3) A failed revocation of the previous session (injected trigger) gives 500, no cookie and only the original session, which still works. (4) A failure while building the response body (memberships SELECT revoked) gives the same outcome. (5) A reset that waited on the warehouse row commits and revokes a session issued meanwhile; `revoked_at >= created_at` holds (Codex reproduction). (6) Replacing another user's session during a two-user reset completes without deadlock, and both users' sessions end revoked (D-031; mutation with the old seed order gives `40P01`) |

Not covered by FOUNDATION-001 (later slices): AT-01–AT-24 business behaviour, idempotent command replay, lock-order concurrency (FOUNDATION-002 onward).

## FOUNDATION-002 inventory (command kernel)
File `apps/api/tests/integration/command-kernel.int.test.ts` (38 tests). It drives the kernel over HTTP through **test-only** commands (`tests/helpers/command-probe.ts`): `probe.increment`, `probe.decrement` and the manager-only `probe.assign`. They change counters in a disposable `kernel_probe` schema that the test creates and drops. No production route, table or migration contains them. A fake clock is fixed at 2026-12-15T19:00Z.

| ID | Group | Acceptance checks covered |
|---|---|---|
| IT-K01 | Idempotency (AT-14, NFR-003), 11 tests | Same key and payload: executes once, replay and lookup return the identical stored body with `replayed: true`. Concurrent same key (CT-K01). Concurrent same key with different payloads (CT-K02). A changed command, target, payload or reason under a used key gives 409 with no effects. Key order and schema-normalized whitespace give the same hash, so the request replays. Keys are scoped per actor: another actor's reuse runs its own role check and operation. A missing or malformed key gives 400 |
| IT-K02 | Atomicity (AT-16, NFR-001, INV-13), 5 tests | An unexpected error or a business rejection thrown after writes removes the probe row, the audit event and the operation, and the same key later executes normally. A CHECK violation midway rolls back the earlier audit write, with no SQL in the 500 body. A failed operation insert (INSERT revoked) rolls back the business change. A committed HELD outcome keeps its own state and audit, replays as HELD after the state changes, and a new key is a new attempt |
| IT-K03 | Historical replay and authorization (D-024, D-025), 8 tests | Replay returns the original APPLIED result after the state changed, when executing now would hold. Replay works after reassignment, while a new attempt by the former assignee gets 403. Revoked membership gives 403 for both replay and lookup. Unauthenticated, other-warehouse and worker-on-manager-command requests are refused with no effects. Revalidation under the lock (CT-K04). Lookup: own key 200; unknown or another actor's key 404; malformed 400; non-member 403; anonymous 401 |
| IT-K04 | Warehouse lock, clock, retryable conflicts (D-016, D-023, D-027), 6 tests | `read committed` and `lock_timeout` `5s` inside the command, reset after it. The clock is read only after the warehouse lock is granted. The business date comes from the warehouse time zone: Asia/Kolkata 2026-12-16, UTC 2026-12-15. `recordedAt` equals the clock instant. Serialization (CT-K03). Lock timeout and deadlock (CT-K05) |
| IT-K05 | Operation and audit records, 8 tests | One commit holds the business change, the audit event (before/after, operation id, clock time) and the operation (actor, key, command, target, canonical SHA-256, status, outcome, result, reason). Kernel-written rows cannot be changed: runtime 42501, owner 23001. Replays and lookups append nothing. Constraints reject: an unknown outcome, HELD with 201, a 409 status, a non-hex hash, a bad command name (all 23514); a missing outcome (23502). An audit row whose operation is missing fails at COMMIT (23503, deferred FK) |

## 8. Validation results (actual runs only)
| Date | Commit | Suite | Command | Passed/Failed/Skipped | Notes / known failures |
|---|---|---|---|---|---|
| 2026-12-13 | 40538b3 + uncommitted FOUNDATION-001 tree (`claude/foundation-001`) | Clean install | `pnpm install --frozen-lockfile` (all `node_modules` deleted first; pnpm store reused) | Pass | Node 24.24.0, pnpm 10.34.10, 344 packages |
| 2026-12-13 | same | Migrations on empty DB, rerun | `docker compose down -v && docker compose up -d db`, then `pnpm db:migrate` twice | Pass | 1st: `FoundationSchema1797120000000` applied; 2nd: no pending migrations. Fresh volume provisioned `wms`, `wms_test`, `wms_e2e` |
| 2026-12-13 | same | Seed | `pnpm db:seed` | Pass | Synthetic DEMO warehouse, manager + worker; passwords from local `.env` (random, uncommitted) |
| 2026-12-13 | same | Lint / typecheck / build | `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass | 0 lint problems; SPA bundle 419 kB (130 kB gzip) |
| 2026-12-13 | same | Unit | `pnpm test` | 33 passed, 0 failed | contracts 11, api 15, web 7 |
| 2026-12-13 | same | Integration (real PostgreSQL 17.12, `wms_test`) | `pnpm test:integration` | 56 passed, 0 failed | 8 files. Earlier runs found and fixed: ICU alias in a date assertion; TypeORM 1.x "Driver not Connected" mapped to 500 instead of 503 |
| 2026-12-13 | same | E2E (Playwright Chromium, production build, `wms_e2e`) | `pnpm build && pnpm test:e2e` | 4 passed, 0 failed | Same-origin SPA, CSP, Secure cookie on localhost |
| 2026-12-13 | same | Manual: real DB outage | Compiled server; `docker compose stop db`, request, `docker compose start db` | Pass | `/health` and `/auth/me` → 503 generic envelope (<10 ms); both 200 after restart with the same session |
| 2026-12-13 | same | Dependency audit | `pnpm audit` | Pass | No known vulnerabilities reported |
| 2026-12-13 | `522dbca` | GitHub Actions CI | `.github/workflows/ci.yml`, run 49145472560 (push) and run 49145584698 (pull_request) | Pass | ubuntu-24.04. Every step succeeded: frozen install, provisioning, lint, typecheck, build, unit, integration, Playwright install, E2E. Status and steps read on 2026-12-14 through the public GitHub API. Per-test counts were not read, because job logs need authentication |
| 2026-12-14 | `522dbca` | Independent review (Codex) | See [report](reviews/FOUNDATION_001_REVIEW_CODEX.md) | **Verdict FAIL** | Reproduced 33/56/4. Temporary adversarial suite: 4 passed, 3 failed (F-01–F-03). Provision-style `ALTER ROLE` as a non-superuser: 42501 (F-04) |
| 2026-12-14 | `522dbca` | Codex adversarial suite, re-run by Claude Code | `vitest run -c vitest.integration.config.ts tests/integration/codex-adversarial.int.test.ts` (temporary copy, removed afterwards) | 4 passed, 3 failed | Same as Codex: stale login `{200, /me 200}`; reset `23514 user_sessions_revoked_ck`; replacement `{500, 2 live sessions}` |
| 2026-12-14 | `522dbca` source + new IT-F09 file | IT-F09 against the original source | Three source files reverted (`git stash`), then `vitest run … session-concurrency.int.test.ts` | 1 passed, 5 failed | (1) expected 401, got 200; (2) login not blocked behind the reset (`settled`, not `blocked`); (3) 2 sessions, not 1; (4) Set-Cookie on the 500; (5) 23514. The lock-order test passed: the original login took no user lock |
| 2026-12-14 | FIX-001 tree (`522dbca` + uncommitted remediation) | IT-F09 | `vitest run -c vitest.integration.config.ts tests/integration/session-concurrency.int.test.ts` | 6 passed, 0 failed | Real separate connections; ordering forced by row locks and `pg_stat_activity` lock-wait barriers |
| 2026-12-14 | same | Codex adversarial suite against the fix | Temporary copy, removed afterwards | 7 passed, 0 failed | Unmodified Codex file |
| 2026-12-14 | same, but `seed.ts` reverted to the `522dbca` per-user order | Lock-order mutation | `vitest run … session-concurrency.int.test.ts -t 'lock order'` | 1 failed, as intended | `QueryFailedError: deadlock detected` (`40P01`). Fixed `seed.ts` restored, byte-identical |
| 2026-12-14 | same | Frozen install | `pnpm install --frozen-lockfile` | Pass | Lockfile up to date. No dependency change; existing `node_modules` |
| 2026-12-14 | same | Lint / typecheck / build | `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass | exit 0 each |
| 2026-12-14 | same | Unit | `pnpm test` | 33 passed, 0 failed | contracts 11, api 15, web 7 |
| 2026-12-14 | same | Integration (real PostgreSQL 17.12, `wms_test`) | `pnpm test:integration` | 62 passed, 0 failed | 9 files: the original 56 plus IT-F09's 6 |
| 2026-12-14 | same | E2E (Playwright Chromium, production build, `wms_e2e`) | `pnpm build && pnpm test:e2e` | 4 passed, 0 failed | |
| 2026-12-14 | same | PV-F01 managed provisioning (**simulation**) | `pnpm test:provisioning` | 100 passed, 0 failed | Three disposable `postgres:17.12-alpine` containers (minimal and broad non-superuser administrators, plus the superuser recipe), about 21 s, all removed. Also passed under macOS bash 3.2. Not a Supabase execution |
| 2026-12-14 | same | Diff and secret checks | `git diff --check`; credential-pattern scan and scan for local `.env` values over all added lines | Pass | Two pattern hits reviewed as false positives (a `printf` URL template and a reference to a test-password constant). No `.env` value present |
| 2026-12-14 | `080275d` (FIX-001) | GitHub Actions CI (push and pull_request) | `.github/workflows/ci.yml` | Pass (owner-reported) | Both updated runs passed, including the first CI run of `pnpm test:provisioning`. Reported by the owner in the [FOUNDATION-002 handoff](handoffs/FOUNDATION_002_PROMPT.md); Claude Code did not read the runs |
| 2026-12-14 | `080275d` | Independent targeted revalidation (Codex) | Codex | Pass (owner-reported) | 33 unit, 69 integration and adversarial tests, 4 E2E tests, 100 provisioning checks. The owner then accepted D-029–D-031 and merged PR #1 as `c83dbcf`. Codex's report is not in the repository |
| 2026-12-14 | `c83dbcf` (baseline, `claude/foundation-002` worktree) | Integration, before any change | `pnpm test:integration` | 62 passed, 0 failed | Confirms the baseline in the new worktree |
| 2026-12-14 | `c83dbcf` + uncommitted FOUNDATION-002 tree | Frozen install | `pnpm install --frozen-lockfile` | Pass | No dependency added; 344 packages |
| 2026-12-14 | same | Lint / typecheck / build | `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass | 0 lint problems; `dist` contains both migrations |
| 2026-12-14 | same | Unit | `pnpm test` | 71 passed, 0 failed | contracts 14, api 50, web 7 (UT-K01–K03 added 38) |
| 2026-12-14 | same | Integration (real PostgreSQL 17.12, `wms_test`) | `pnpm test:integration` | 100 passed, 0 failed | 10 files: the 62 earlier tests plus 38 in IT-K01–K05. The deadlock case takes about 1.1 s (`deadlock_timeout` 1 s) |
| 2026-12-14 | same | Repetition (flakiness check) | `vitest run … command-kernel.int.test.ts` five times | 5 × 38 passed | Barrier-ordered concurrency, lock-timeout and deadlock cases stable |
| 2026-12-14 | same, with one kernel defect injected at a time | Mutation checks | `vitest run … command-kernel.int.test.ts`; kernel restored byte-identical (SHA-256 checked) | All four caught | M1 no warehouse `FOR UPDATE`: 8 failed. M2 replay compares only the payload hash: 2 failed (changed command, changed target). M3 no user/session revalidation: 2 failed. M4 clock read before the lock: 7 failed |
| 2026-12-14 | same | Migration down/up | TypeORM `undoLastMigration`, then `runMigrations` on `wms_test` (scratch script, not committed) | Pass | Down restores the FOUNDATION-001 state (no `outcome`, FK not deferrable, 100–599 status check); re-apply restores the kernel constraints |
| 2026-12-14 | same | E2E (Playwright Chromium, production build, `wms_e2e`) | `pnpm test:e2e` | 4 passed, 0 failed | Setup migrated the existing `wms_e2e` in place, FOUNDATION-001 schema → `CommandKernel1797206400000` |
| 2026-12-14 | same | PV-F01 managed provisioning (**simulation**) | `pnpm test:provisioning` | 100 passed, 0 failed | The new migration applies under both recipes, and the verifier passes after it (grants unchanged). Not a Supabase run |
| — | — | Hosted smoke (Railway + Supabase) | — | **Not run (blocked)** | No hosting access/credentials provided; nothing deployed or created |

## Milestone 04 — planned adversarial validation (not executed)
All AT-01–24 remain P0; retain existing test plan. Use isolated real PG, serial test groups, truncate/reseed; separate connections and barriers for concurrency, both execution orders.

| Case | Assertions | AT |
|---|---|---|
| End-to-end milk demo | 90 on hand before dispatch, 60 after, 50 available/10 held; replay unchanged | 01,03,13 |
| Same-batch two receipts, reverse putaway | FIFO age preserved; QC split; wrong scans and conflicting metadata rejected | 03,07,17 |
| Two 60-unit orders vs 100 | one full allocation only; repeated SKU lines aggregated | 06 |
| Loss 100/80/30 and competing claims | 70 physical, 0 available, 10 deficit; oldest preserved; unsupported tasks frozen/invalidated; F loss exact | 09,16 |
| Empty location competing SKUs; 60kg+30kg+20kg | reject incompatible/excess; partial claim conversion no double count; config race; unknown weights | 04,05,23 |
| Short pick and packed expiry | actual qty only; freeze doubtful stock; recover expired F before replacement; repack snapshot | 08,10,11,12 |
| Start/cancel and handover/cancel races | no premature release; actual complete departure once; late normal confirm cannot double deduct | 11–13 |
| Unknown intake 5, identify 3, remove 2 | combined physical conservation; occupancy includes unknown; no second receipt | 03,23 |
| Replay/rollback | same key concurrent once; different command/target/body conflict; replay after reassignment; injected failure rolls back | 02,13,14,16 |
| Authorization | worker cannot execute other's task; manager must self-assign; revocation race; CSRF; append-only grants; anon Data API denied | 15,16 |
| Planning | 70 units/7 days ×7×1.2=84; available50/backlog20 shortage54; missing coverage; distinct orders; multi-day hours | 18,19 |
| Finance/intelligence/spatial | 3×1.2345=3.7035 displays 3.70; unknown costs; loss snapshot; read-only recommendations; coordinates roundtrip | 21–24 |
| Setup/mobile | fresh migrations, seed, manager/worker browser flow; reload pending confirmation; hosted HTTPS health/login | 20 |

Invariant oracle after integration mutations: nonnegative balances; Q equation; F=sum associated balances; order-line bound; executable source claims+S<=physical (explicit frozen uncertainty separate); ledger projection equals balances; combined unknown custody conservation; occupancy+pending within configured limits except explicit violation; unique shipment/key; no duplicate effects. Read services read-only. Test dates in UTC/Asia/Kolkata, exact numeric bounds. Record commands, actual outcomes, failures/skips and commit; no tests executed as of architecture approval.
