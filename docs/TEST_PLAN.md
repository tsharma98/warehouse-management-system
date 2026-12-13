# Test Plan

> **Status:** FOUNDATION-001 tests were implemented and executed locally on 2026-12-13. Codex's independent review of `522dbca` returned FAIL (F-01 to F-04, see [disposition](FOUNDATION_001_REVIEW_DISPOSITION.md)). The FIX-001 regression tests (IT-F09) and the simulated managed-host provisioning check (PV-F01) were added and executed on 2026-12-14. Results are in §8. Business acceptance tests AT-01–AT-24 are planned and **not yet executed**. Record only real results in §8.

Tests trace to requirement IDs in [REQUIREMENTS.md](REQUIREMENTS.md). Tooling is chosen after architecture is accepted. Acceptance tests AT-01–AT-27 and the demo scenario are defined once, in REQUIREMENTS.md §4–5 (not duplicated here); AT-## also names EC-##.

## 1. Strategy
_Tooling (D-018, pins D-029): Vitest unit tests per package; Vitest + Supertest integration tests against an isolated real PostgreSQL 17 database (`wms_test`, serial files, truncate/reseed per test); Playwright end-to-end against the production build and `wms_e2e`; GitHub Actions with a PostgreSQL service. Levels: unit, integration (API+DB, rollback, constraints), end-to-end demo, concurrency/idempotency, security/authorization. P0 AT-01–AT-24 gate submission; AT-25–27 and P1-T## are conditional on validated P0 and are not submission gates._

## 2. Acceptance criteria traceability
| Requirement | Acceptance criterion | Test ID(s) | Status |
|---|---|---|---|
| FR-001–006, 008–013 (P0 core) | See REQUIREMENTS.md §1 and §4 | per REQUIREMENTS.md Tests column | Planned |
| FR-019–024 (P0 amendments) | AT-18–AT-24 | AT-18, 19, 21, 22, 23, 24 | Planned |
| NFR-001–006 (P0) | Atomicity, concurrency, idempotency, authz/audit, uncertainty, reproducibility | AT-16; AT-05/06/23; AT-02/13/14; AT-15; AT-09/11; AT-20 | Planned |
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

## 4. Integration tests
(API + database, transaction rollback, constraint enforcement.)
| ID | Scope | Scenario | Expected | Status |
|---|---|---|---|---|
| IT-F01–F08 | FOUNDATION-001 | See FOUNDATION-001 inventory below | | Passed 2026-12-13 |
| IT-F09 | FOUNDATION-001-FIX-001 | Session issuance, replacement and reset under concurrency (inventory below) | Review F-01–F-03 cannot recur | Passed 2026-12-14 (FIX-001 tree); 5 of 6 fail on the `522dbca` source |
| PV-F01 | FOUNDATION-001-FIX-001 | Managed-host provisioning, **simulated** non-superuser administrator: `pnpm test:provisioning` (`infra/db/managed-sim.sh`) | Managed recipe works and is idempotent; superuser recipe refused with 42501; migrate and seed work; the verifier catches each injected violation; runtime and API roles are denied | Passed 2026-12-14 (simulation only; not a Supabase run) |

## 5. End-to-end workflows
| ID | Workflow | Steps | Expected | Status |
|---|---|---|---|---|
| E2E-F01 | Sign-in shells (`tests/e2e/auth.spec.ts`) | Manager desktop and worker phone-size sign-in, cross-role redirect, sign-out, wrong password, cookie flags | Role-specific shells; worker gets 403 from manager API; HttpOnly/Lax/Secure cookie | Passed 2026-12-13 |

## 6. Concurrency & idempotency tests
| ID | Scenario (e.g. simultaneous actors on same stock; retried request) | Expected invariant | Status |
|---|---|---|---|
| CT-001 | | | Not started |
| CT-F01 | Login racing a credential reset; failed session replacement; multi-user reset racing a cross-user session replacement (IT-F09; separate connections; ordering forced by real row locks and `pg_stat_activity` lock-wait barriers, no sleeps) | No session issued from obsolete credentials; replacement all-or-nothing; reset commits and revokes; no deadlock | Passed 2026-12-14 |

## 7. Security tests
(Authentication, role-based authorization, input validation, audit trail.)
| ID | Scenario | Expected | Status |
|---|---|---|---|
| ST-F01 | Auth, CSRF, rate limit, cookie, roles, append-only grants: IT-F03–F06 | See inventory | Passed 2026-12-13 |
| ST-F02 | Session security under concurrency (IT-F09) and least-privilege provisioning on a simulated managed host (PV-F01) | See IT-F09 and PV-F01 | Passed 2026-12-14 (PV-F01 simulated only) |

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
| — | FIX-001 commit | GitHub Actions CI | `.github/workflows/ci.yml` | **Pending** | Triggered by the owner-authorised push on 2026-12-14. This is the first CI run of the `pnpm test:provisioning` step. Record the actual result here |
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
