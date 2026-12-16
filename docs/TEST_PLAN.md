# Test Plan

> **Latest (2026-12-15):** final candidate `c226022`, see FINAL-DELIVERY in §8. RV-02 is an open release blocker.
>
> **Status (2026-12-15):** AT-01–AT-24 pass on `33ef0d0` locally, and in CI on `b619d80` (same code); see the [P0 acceptance matrix](P0_ACCEPTANCE_MATRIX.md), the [requirements audit](REQUIREMENTS_AUDIT.md) and RELEASE-INTEGRATION in §8. Independent revalidation of the last corrections and hosted validation are pending. Record only real results in §8.

## Final visual acceptance — Codex, 2026-12-15

Application `c2260222741a182ebdd13d91cd148ee7cc3e707e`, exact archive and new PostgreSQL 17.12 database. Actual results: build/typecheck PASS; **36 focused web unit tests / 6 files PASS**; standard demo setup/walkthrough PASS; **23 distinct independent browser/SQL scenario groups PASS**, including VQ-01–05, 231 locations/15 zones, late selection among 220 balances, mobile refusal/pending/reload/retry/held feedback, SQL quantity comparisons and keyboard navigation. No document overflow in 36 manager page/width combinations. Text sample: 2,223 checks, minimum 5.17:1. Tile borders miss the proposed 3:1 target (FVA-01). WebKit unavailable; actual screen reader not run. Full author suites/CI and lint not repeated. Earlier harness/setup failures and corrected results retained.

**Visual verdict: PASS WITH LIMITATIONS; overall release remains blocked separately.** Restricted functional investigation not resumed. [Findings, exact evidence and limitations](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md). Publication preparation reviewed artifacts only; no further tests were executed.

Tests trace to requirement IDs in [REQUIREMENTS.md](REQUIREMENTS.md). Tooling is chosen after architecture is accepted. Acceptance tests AT-01–AT-27 and the demo scenario are defined once, in REQUIREMENTS.md §4–5 (not duplicated here); AT-## also names EC-##.

## 1. Strategy
_Tooling (D-018, pins D-029): Vitest unit tests per package; Vitest + Supertest integration tests against an isolated real PostgreSQL 17 database (`wms_test`, serial files, truncate/reseed per test); Playwright end-to-end against the production build and `wms_e2e`; GitHub Actions with a PostgreSQL service. Levels: unit, integration (API+DB, rollback, constraints), end-to-end demo, concurrency/idempotency, security/authorization. P0 AT-01–AT-24 gate submission; AT-25–27 and P1-T## are conditional on validated P0 and are not submission gates._

## 2. Acceptance criteria traceability
| Requirement | Acceptance criterion | Test ID(s) | Status |
|---|---|---|---|
| FR-001–006, 008–013 (P0 core) | See REQUIREMENTS.md §1 and §4 | per REQUIREMENTS.md Tests column | Passed locally 2026-12-15 ([matrix](P0_ACCEPTANCE_MATRIX.md)) |
| FR-019–024 (P0 amendments) | AT-18–AT-24 | AT-18, 19, 21, 22, 23, 24 | Passed locally 2026-12-15 ([matrix](P0_ACCEPTANCE_MATRIX.md)); reviewed by Claude Code in FINAL-ACCEPTANCE, §8 |
| NFR-001–006 (P0) | Atomicity, concurrency, idempotency, authz/audit, uncertainty, reproducibility | AT-16; AT-05/06/23; AT-02/13/14; AT-15; AT-09/11; AT-20 | Passed locally 2026-12-15 ([matrix](P0_ACCEPTANCE_MATRIX.md)) |
| NFR-001, NFR-003, NFR-004 (kernel level) | AT-14 (same key, different command/target/payload → 409) and AT-16 (failure midway → rollback) for any command run through the kernel; historical replay; actor revalidation | IT-K01–IT-K05 | Passed 2026-12-14 with test-only commands. Each business slice must still show AT-14/AT-16 for its own commands |
| FR-025–027 (P1 optional) | AT-25–AT-27 | AT-25, AT-26, AT-27 | Conditional |
| FR-007, 015, 016, 028, 029; NFR-007, 008 (P1) | Refinements below | P1-T01–P1-T07 | Conditional |
| DOC-01 | Concise source-cited comparison with access limitations, no unsupported claims | Review | Not done ([audit](REQUIREMENTS_AUDIT.md)) |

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

## INV-CORE inventory (inventory engine and master data)
Real PostgreSQL, a fixed clock at 2026-12-15T06:00Z, and the invariant oracle (`tests/helpers/inventory-oracle.ts`) after every mutating scenario. Master data runs through its real HTTP commands. Inventory primitives run inside **test-only** commands through the real kernel (`runTestCommand`, `placeStock`, `insertTask` in `tests/helpers/inventory.ts`), because no workflow endpoint exists yet. Contracts: [INV_CORE_CONTRACTS.md](INV_CORE_CONTRACTS.md).

| ID | File / group | Acceptance checks covered |
|---|---|---|
| IT-C01 | `catalog.int.test.ts`, 14 tests | Zones, locations and SKUs: create/list/update with audit and `expectedVersion` (409 STALE_VERSION); duplicate codes and names; 400 validation writes nothing. AT-14 replay and changed-payload conflict, AT-16 nothing recorded on rejection. Workers, other-warehouse managers and anonymous callers refused; another warehouse's ids give 404. AT-24 spatial, capacity, weight and capability round-trip; concurrent same-code creates (one 201, three 409). Scan resolution case-insensitive and unambiguous. BP-03: capacity, weight, capability, type, deactivation and tracking changes refused when they would invalidate stored or incoming stock |
| IT-I01 | `inventory-core.int.test.ts` — receipt layers, 2 tests | One layer per receipt; BP-11 metadata, conflicting expiry (409), future receipt time, wrong-SKU tracking; same rules in the database (23514); layers append-only (42501 runtime, 23001 owner); a lot without a committed operation fails at COMMIT (23503) |
| IT-I02 | ledger, 7 tests | Conservation through receipt, QC, two putaways and a costed loss, explained by movements with operation, command and actor. Over-withdrawal 409 and whole-command rollback (AT-16); the database refuses a bypassing movement (23514). Replay moves stock once (AT-14). No UPDATE, DELETE or TRUNCATE of balances or movements (42501); a balance cannot be inserted with stock (23514); owner cannot delete balances, change identity or rewrite movements (23001). NULLS NOT DISTINCT identity (23505). Movement shape, quantity, IDENTIFICATION and cost checks (23514); endpoints on another lot (23503). Cross-warehouse references: 404 in primitives, 23503 in the database |
| IT-I03 | commitments, 4 tests | Eligible/available reservation, 409 INELIGIBLE_STOCK with reasons and INSUFFICIENT_STOCK. S→F with PICK custody commits; F without custody or custody without F fails at COMMIT (23514) with nothing recorded; F→H with DISPATCH; audited before/after. Only architecture transitions; Q immutable (23001); buckets equation (23514); no delete. AT-09 primitives: 100 stock, 80 committed, loss 30 → physical 70, reserved 70, available 0, deficit 10; without S→D the loss is refused |
| IT-I04 | claims, 1 test | Independent source claims cannot exceed a balance; a PICK claim is its S and is not subtracted twice |
| IT-I05 | eligibility and expiry, 2 tests | Expiry ≤ business date in each warehouse's zone (DEMO Asia/Kolkata 2026-12-16 vs OTHER UTC 2026-12-15 at 19:00Z); expired backing reported, not converted; FEFO then FIFO order, skipping frozen, restricted and fully reserved balances |
| IT-I06 | placement, 4 tests | AT-04: blocked, inactive, incompatible, mixed (stored, pending and unidentified) destinations refused with no mutation. Capacity includes physical, unidentified and pending. AT-23: 100 kg limit, 60 kg stored, 30 kg pending refuses 20 kg; two concurrent 10 kg claims, exactly one wins; confirm converts its own claim at full capacity; cancel releases the claim. Unknown weight fails closed under a limit |
| IT-I07 | concurrency, 3 tests | Concurrent commitments, withdrawals and capacity claims serialized on the warehouse lock (lock barrier): exactly one of two succeeds |
| IT-I08 | unidentified custody, 1 test | `identifyUnidentified`: a worker is refused (403); more than the remaining quantity is refused (409); both record nothing. A manager's conversion creates an IDENTIFICATION layer whose arrival time is kept to the microsecond, RESTRICTED uncommitted custody at the exception's location, the counter and the audit. Database: IDENTIFICATION into non-restricted custody or another layer, RECEIPT into an identified layer, and an identified layer with a different arrival time are all refused (23514). An exception holding custody cannot be resolved (23514); the oracle flags a counter that disagrees with the ledger |
| IT-I09 | read models, 3 tests | FR-005 summary (physical, by condition, restricted, eligible, reserved, available, custody, frozen, unidentified); manager-only (worker and other manager 403, anonymous 401); validation 400; GETs record nothing; `REPEATABLE READ` + `READ ONLY` snapshot hides a movement committed during the read |
| IT-I10 | oracle, 1 test | A balance changed outside the ledger is detected |
| IT-I11 | owner policies (D-035), 3 tests | Blocked location (blocked through the real HTTP command): new allocation is refused (LOCATION_BLOCKED) and so is placement; the stock stays physical and S stays reserved (`reservedIneligible`). Unknown-age adjustment layers: actual discovery time, `receivedAt` null in both reads, eligible, ordered after known-age layers by discovery time; a future discovery time or a receipt after discovery is refused (400); the database refuses a RECEIPT into an adjustment layer, a receipt layer without age, an adjustment layer without discovery time, and receipt after discovery (23514). Expiry-controlled goods with unverified metadata are recorded but never eligible (MISSING_METADATA); with verified expiry they sort after the known-age layer of the same expiry; a batch-only SKU still needs its batch (400, 23514) |
| IT-M | `migrations.int.test.ts` (+1, +1 assertion) | The inventory core reverts cleanly (no tables or functions left), foundation data survives, and it re-applies. No `wms` function keeps the default EXECUTE grant to PUBLIC |
| E2E-I | `tests/e2e/setup-inventory.spec.ts`, 4 tests | Manager UI: zone create and rename; location validation, capabilities, capacity, kg weight limit and spatial round-trip (AT-24), blocking; SKU with tracking, weight, cost and identifier; read-only inventory tabs. Stale edit: a background refresh (simulated return to the tab) keeps the user's input and original version and shows a newer-version notice; save is refused, Reload shows the other change, save succeeds. A zone rename started before a concurrent rename is refused, not saved over it. Worker redirected away from setup and refused by the API (403) |
| UT-I | contracts `catalog.test.ts` (28), api `numbers.test.ts` (9), web `command.test.ts` (3) and `form-values.test.ts` (21) | Code normalization, capability sets, exact money/metres, spatial validation, paging; safe-integer and bigint aggregates; one Idempotency-Key per unchanged request; exact kg ↔ g conversion |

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
| 2026-12-14 | `93893a7` (FOUNDATION-002 candidate) | Independent review (Codex) | See [report](reviews/FOUNDATION_002_REVIEW_CODEX.md) | **Verdict PASS** (preserved report) | 71 unit; 100 integration plus 2 temporary Codex tests; migration apply, rerun, rollback and re-upgrade probe; lint, typecheck and build. Mutation evidence inspected, not rerun. CI owner-confirmed. The owner accepted D-033 and merged PR #2 as `525bf67` |
| 2026-12-14 | `525bf67` (baseline, `claude/inv-core` worktree) | Integration, before any change | `pnpm test:integration` against the worktree's own PostgreSQL (`wms-inv-core` Compose project, port 55433) | 100 passed, 0 failed | Separate databases; the shared `wms-db-1` was not used |
| 2026-12-14 | `525bf67` + uncommitted INV-CORE tree | Defects found by the new tests during development (all fixed) | `vitest run … inventory-core.int.test.ts` | First run 13 failed, 15 passed → 28 passed | Custody trigger used `CASE` over a field missing on one table (`record "new" has no field`); `UPDATE … RETURNING` through TypeORM returned `[rows, count]` and left an audit `entity_id` null; `/lots` count query bound an unused parameter (500); test field names; audit order under an equal fixed clock. A review of the grants found the runtime role could insert a balance with stock: closed with an INSERT guard and a test (23514) |
| 2026-12-14 | same | Lint / typecheck / build | `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass | 0 lint problems; SPA bundle 473 kB (142 kB gzip) |
| 2026-12-14 | same | Unit | `pnpm test` | 132 passed, 0 failed | contracts 42, api 59, web 31 |
| 2026-12-14 | same | Integration (real PostgreSQL 17.12, isolated `wms_test`) | `pnpm test:integration` | 143 passed, 0 failed | 12 files: the 100 earlier tests, IT-C01 (14), IT-I01–I10 (28) and the inventory-core rollback test |
| 2026-12-14 | same | Migration down/up on the development database | TypeORM `undoLastMigration`, then `runMigrations` on the isolated `wms` (scratch script, refuses any other port or database) | Pass | `InventoryCore1797292800000` reverted, then applied again |
| 2026-12-14 | same | E2E (Playwright Chromium, production build, isolated `wms_e2e`) | `pnpm test:e2e` | 7 passed, 0 failed | The 4 earlier tests plus E2E-I (3). Setup migrated `wms_e2e` through all three migrations |
| 2026-12-14 | same | E2E repeat on the persisted `wms_e2e` | `pnpm build && pnpm test:e2e` | 5 passed, 2 failed → fixed → 7 passed twice in a row | Test defect: fixed zone names in E2E-I collided with the previous run's rows (zone names are unique per warehouse, 409). Zone names now carry the per-run suffix, as codes already did. Lint and typecheck re-passed |
| 2026-12-14 | same (final tree) | Final re-run | `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm build` | Pass; 132 unit, 143 integration | No dependency change (lockfile up to date). SPA 473 kB (142 kB gzip) |
| 2026-12-14 | same | Diff and secret checks | `git diff --check`; trailing-whitespace scan of untracked files; credential-pattern scan and scan for local `.env` values | Whitespace: pass. **Secret scans: invalid** | **Correction (found later the same day):** the per-file loop (`for f in $files`) does not word-split under zsh, so the credential and `.env` scans examined no file, and the "no hits" result proved nothing. Redone correctly before the follow-up commit (row below). `.env` is git-ignored; no build or test output is untracked |
| 2026-12-14 | same | PV-F01 managed provisioning (**simulation**) | `pnpm test:provisioning` | 100 passed, 0 failed | The inventory migration applies under both recipes. The verifier now also requires SELECT/INSERT only on `lots`, `inventory_movements` and `inventory_balances`, and append-only triggers on `lots` and `inventory_movements`. It passes. Not a Supabase run |
| 2026-12-14 | `525bf67` + INV-CORE tree with the D-035 changes | Owner-policy changes (D-035) and frozen-contract confirmation | — | — | Changes made in place to the uncommitted migration `1797292800000` |
| 2026-12-14 | same | Inventory integration, first run | `vitest run … inventory-core.int.test.ts` (in the full suite) | 1 failed, 145 passed | The oracle's BP-11 check still required metadata on every layer; updated to the D-035 rule, and a D-035 provenance check added. Then 31/31 |
| 2026-12-14 | same | PV-F01 managed provisioning (**simulation**), first run | `pnpm test:provisioning` | Failed: `function wms.check_intake_provenance() grants EXECUTE to PUBLIC` | Real gap in the new trigger function: fixed by adding it to the migration's REVOKE. The integration suite missed it, so `migrations.int.test.ts` now asserts no PUBLIC EXECUTE on any `wms` function; with the REVOKE removed (temporary copy, restored byte-identical) that assertion fails (`public_function_grants` 1) |
| 2026-12-14 | same | Dev and E2E databases moved to the new revision | Scratch refresh script (isolated `wms` and `wms_e2e` on port 55433 only) | Pass | The databases held the earlier, never-committed revision, whose schema lacks the new function. The first revert failed on `DROP FUNCTION` and rolled back. The script then created a placeholder function for that one transition. After the fix: reverted and re-applied on both, plus a clean down/up of the new revision on `wms`, then reseeded |
| 2026-12-14 | same (final) | Lint / typecheck / build | `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass | SPA 474 kB (142 kB gzip) |
| 2026-12-14 | same (final) | Unit | `pnpm test` | 132 passed, 0 failed | contracts 42, api 59, web 31 |
| 2026-12-14 | same (final) | Integration (real PostgreSQL 17.12, isolated `wms_test`) | `pnpm test:integration` | 146 passed, 0 failed | 12 files: the previous 143 plus IT-I11 (3); IT-I08 rewritten |
| 2026-12-14 | same (final) | E2E (Playwright Chromium, production build, isolated `wms_e2e`) | `pnpm test:e2e` | 7 passed, 0 failed | |
| 2026-12-14 | same (final) | PV-F01 managed provisioning (**simulation**) | `pnpm test:provisioning` | 100 passed, 0 failed | Not a Supabase run |
| 2026-12-14 | `2ec4ae4` (PR #3, opened by the owner) | GitHub Actions CI, push event, run 49230696085 | `.github/workflows/ci.yml` | **Failed at `pnpm test:e2e`**; every earlier step passed | Read through the public GitHub API. The log and the Playwright report need authentication, so the failing test is unknown. Its E2E step took about 5 s longer than the passing run's, consistent with one assertion timing out |
| 2026-12-14 | `2ec4ae4` | GitHub Actions CI, pull_request event, run 49230894303 | same | Pass, all steps | Same tree (branch based on `main`) |
| 2026-12-14 | `2ec4ae4` | Local attempts to reproduce the CI failure | `wms_e2e` reverted to empty, then `CI=true TZ=UTC LANG=C.UTF-8 pnpm test:e2e`; then 12 consecutive `CI=true pnpm test:e2e` runs | 7/7; then 12 of 12 runs passed (84 tests) | Not reproduced. **Cause of the CI failure not confirmed** |
| 2026-12-14 | `2ec4ae4` + web fix | Defect found by reviewing the edit flow for timing races | — | — | (1) Location and SKU editors were keyed by the record version, so a background refetch (`refetchOnWindowFocus`) after another manager's save reset the form and discarded unsaved input. (2) Zone rename sent the version current at submit time, so after a refetch it silently overwrote a concurrent rename (lost update). Fix: the edit keeps the version it started from (`useEditBaseline`); only an explicit Reload moves it forward; a newer-version notice appears; a stale rename offers Reload. A plausible, unconfirmed cause of the CI failure |
| 2026-12-14 | same, web fix stashed (old code), new E2E kept | Old-code check | `pnpm build && pnpm test:e2e`, 3 runs; files restored byte-identical (SHA-256 checked) | 6 passed, 2 failed, in each of the 3 runs | The new stale-edit test fails (no notice: the form had been reset). The new rename test fails because the old code saved over the concurrent rename |
| 2026-12-14 | same, with fix | Lint / typecheck / build / unit / integration | `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:integration` | Pass; 132 unit, 146 integration | SPA 475 kB (143 kB gzip) |
| 2026-12-14 | same, with fix | E2E, repeated | `CI=true pnpm test:e2e` five times | 8 passed each time (40/40) | |
| 2026-12-14 | `2ec4ae4` + follow-up tree | Diff and secret checks, redone | `git diff --check`; over every added line since `525bf67` (61 files, committed and uncommitted): credential patterns, personal data, and each local `.env` value (8+ characters) reported by variable name only. The pattern was first checked against a synthetic positive | Pass | No credential pattern or personal data. `.env` values found only for non-secret settings (`NODE_ENV`, `SEED_WAREHOUSE_TIMEZONE`, `COMPOSE_PROJECT_NAME`); no password or database-URL value. So the pushed `2ec4ae4` contains none either |
| — | — | Hosted smoke (Railway + Supabase) | — | **Not run (blocked)** | No hosting access/credentials provided; nothing deployed or created |

Publication verification (2026-12-14): owner accepted the INBOUND handoff and authorized commit/push/PR only. Staged scope and migration ownership checked; frozen inventory contracts/primitives unchanged. Two extra EOF blank lines found by the staged diff check were removed (whitespace only). No successful suite was rerun for publication.

### INBOUND completion takeover — 2026-12-14

Candidate: uncommitted `claude/inbound` on `669eac3b7b2cf8e3614eb5e88179dd2cf8d02d48`. Claude Code's existing implementation preserved; Codex completed the confirmed gaps. Node 24.24.0 / pnpm 10.34.10. Existing isolated Compose project `wms-inbound`, PostgreSQL **17.12** at local port **55441**; integration `wms_test`, browser `wms_e2e`, HTTP port **3141**. Configuration/container identity checked before execution. Only this integration schema was rebuilt; no other worktree/database reset.

| Check executed | Actual result |
|---|---|
| Initial `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` | Pass; 136 unit tests (contracts 42, API 59, web 35) |
| Initial `pnpm test:integration` | 14 files / 173 tests passed |
| Initial `pnpm test:e2e` | 9 passed; Claude's extended shortage/close-short browser scenario passed |
| After source validation fixes: `pnpm --filter @wms/api test:integration -- inbound-safety.int.test.ts` | Vitest ran the **full** 14-file suite despite the trailing selector: **179 passed, 0 failed**, including 6 added regressions |
| Final `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` | Pass; **136 unit tests**, 0 failed. Lint/typecheck rerun after the final browser-test edit, also pass |
| Final `pnpm test:e2e` | **9 passed, 0 failed**, production build; expanded unexpected-intake lost-response/reload/retry assertion included |
| Read-only `infra/db/verify-provisioning.sql` via psql on this container's `wms_test` | Pass: roles, database grants and migrated schema verified; not a managed-provider simulation/hosted check |
| `git diff --check`; changed/untracked-file whitespace and local `.env` password-value scan | Pass; 48 files examined before this evidence entry, 0 trailing-whitespace files, 0 local-password matches. Frozen inventory/catalog files have no diff |

Scoped acceptance evidence (32 inbound integration tests plus migration coverage):
- FR-002 / AT-02/03/14: partial receipts, separate immutable receipt layers, metadata conflicts, excess refusal, concurrent duplicate replay, incompatible key reuse, explicit close-short after worker report.
- FR-003 / AT-03: accepted/hold/rejected splits, hold re-inspection and manager actual removal; rejected goods remain physical until removal. Unidentified intake 5 → identify 3/remove 2 conserves custody and original arrival age.
- FR-004 / AT-04/05/17/23: raw identity scans rejected without effects; source and destination claims, concurrent capacity/weight/source races; partial/full confirmation converts claims, cancellation releases them. Blocked, incompatible and unknown-weight placement refused.
- AT-15/16: role/warehouse/assignee checks, membership deactivation, attributable operations/audits; injected receipt and putaway failures roll back ledger and progress together.
- RESERVE-ADJUST shared-contract regressions: frozen QC/putaway refused at creation/start/confirm, sources blocked after start refused, adjustment-cancelled OPEN tasks cannot start; started loss retains destination claims until reported verified no-movement/close-short. Task reconciliation leaves the adjustment-owned freeze open. Subsequent verified 6-unit putaway consumes its new claim exactly. A source discrepancy freezes other work until manager resolution.
- FR-012 / AT-20 scoped browser: manager expectation → mobile scanned 50+40 receipt → lost-response recovery across reload → QC → directed putaway → unexpected intake with lost response/reload/replay → worker shortage report → manager close-short. Both pending commands block conflicting submissions and apply once.
- Migration tests cover inbound down/reapply, scoped objects and runtime grants. No frozen primitive or RESERVE-ADJUST branch changes.

Limitations: this is implementation validation, not independent review; no combined INBOUND+RESERVE-ADJUST application run or full cross-slice AT-01 claim. No CI/publication/hosted/scanner-hardware/throughput run performed. Existing manager `useCommand` forms keep keys in memory; persisted reload recovery covers worker task actions. Build passes with a >500 kB bundle warning. See [handoff](INBOUND_CONTRACTS.md) for integration ownership and remaining slices.
### RESERVE-ADJUST — Codex implementation validation (2026-12-14)

Tree: uncommitted `codex/reserve-adjust`, base `669eac3b7b2cf8e3614eb5e88179dd2cf8d02d48`. Worktree `/private/tmp/wms-reserve-adjust`. Commands below actually executed; `.local/pnpm` is an ignored wrapper selecting installed Node 24.24.0 and Corepack pnpm 10.34.10. No dependency or lockfile change. This is implementer validation, not independent approval.

| Executed command | Actual result |
|---|---|
| `.local/pnpm install --frozen-lockfile` | Passed; existing pinned dependencies |
| `.local/pnpm lint` | Passed, no lint errors |
| `.local/pnpm typecheck` | Passed, including browser test TypeScript |
| `.local/pnpm build` | Passed; SPA 489.89 kB / 146.33 kB gzip |
| `.local/pnpm test` | 141 passed: contracts 51, API 59, web 31 |
| `.local/pnpm test:integration` | 170 passed / 13 files, real PostgreSQL 17.12; includes 24 new slice cases and migration rollback/reapply/permission checks |
| `.local/pnpm exec playwright test -c tests/e2e/reserve-adjust.playwright.config.ts` | Four Chromium tests passed against the production build on port 33209 |
| `PATH="$PWD/.local:/Users/tanishksharma/.nvm/versions/node/v24.24.0/bin:$PATH" .local/pnpm test:provisioning` | 100 checks passed in disposable containers/random ports; managed-provider defaults revoked on new objects; simulation only |
| `git diff --check` | Passed |
| Python scan of all 26 then-changed/untracked source/doc files against private `.env` password values | No matches; `.env` and `.local` ignored. Not a general secret-scanner claim |

Isolation: Docker project `codexreserveadjust`, host port 55479, databases `reserve_adjust_test` and `reserve_adjust_e2e`; no shared development resources reset or mutated. Main checkout remained clean. Browser data uses unique per-run codes. Existing inventory test changes are only the owner-approved real order/line fixture setup and cancellation lifecycle setup needed by the new FK/equation.

Coverage:
- **AT-06/07:** two concurrent 60-unit orders vs 100; full-order/multi-SKU insufficiency; repeated SKU aggregation; FIFO/FEFO; receiving/restricted/expired exclusion; warehouse lock barrier with separate observer connection.
- **AT-08 (reservation portion):** lazy expired S→D; expired F retained and replacement held; blocked S retained on shortage then complete alternative replacement. Release/pick/dispatch portions remain OUTBOUND.
- **AT-09:** 100 physical/80 reserved/loss 30 → 70 physical/70 S/10 D/0 available; oldest reservations protected; physical F loss paired with F→D; cost snapshot and immutable replacement lineage.
- **AT-14/16:** exact loss retry once and changed-payload key conflict; create replay; stale order/balance refusal; simultaneous loss observations produce one applied/one stale; failed operation insertion rolls allocation back with unchanged movements/audit/operations.
- **AT-15 (slice authorization):** workers and other-warehouse managers cannot create orders or mutate/read adjustments. Task-assignee acceptance remains in execution slices.
- Physical gains violating placement remain recorded/restricted/blocked; unsupported started putaway/pick claims retain uncertainty and freeze source; unsafe reconciliation refused; corrected physical count closes only the slice exception without automatic acceptance or unblock.
- Frozen inventory oracle plus `ORDER_INVARIANTS` checks ledger conservation, custody/backing, exact line equations and replacement lineage after slice integration scenarios. Deferred line equation rejects a tampered reserved quantity at COMMIT.
- Browser: create repeated-line order → reserve → loss → new gain → replacement; stale edit/reload; committed gain with aborted response → reload/exact retry → no duplicate stock; physical violation → corrective loss → verified exception closure.

Development failures were corrected and rerun: integration fixture dangling order-line references/lifecycle and unordered response assumptions; initial browser fixture used `scanIdentifiers` instead of `identifiers`; reconciliation selectors matched a transient status and the gain form's SKU options. The final four-browser run passed. Lint/typecheck caught a temporary malformed property during the reconciliation UI edit; final checks pass.

Not claimed: full AT-01–24, full outbound recovery/released-task regeneration, integrated INBOUND behavior, CI, hosted Supabase validation, hardware scanning or representative throughput. Independent review remains pending. Integration obligations/limits: [RESERVE_ADJUST_CONTRACTS](RESERVE_ADJUST_CONTRACTS.md).

### Milestone B — combined integration validation (2026-12-14)

Tree: baseline `669eac3`, pinned INBOUND `b19e525` merged as `1595de3`, then pinned RESERVE-ADJUST `4cd8c85` as `318ccb6`, plus uncommitted `milestone-b.int.test.ts` and integration documentation. Node **24.24.0**, pnpm **10.34.10**, PostgreSQL **17.12**. New container `wms-milestone-b-pg`, loopback DB port **55489**, databases `milestone_b_test` / `milestone_b_e2e`, browser server **33489**. No existing development database reset. No hosted or independent-review claim.

| Executed command | Actual result |
|---|---|
| `pnpm install --frozen-lockfile` | Pass; lockfile unchanged. Initial sandbox DNS failure corrected with network-enabled execution |
| `pnpm db:migrate` twice on empty isolated test DB | Five migrations applied in timestamp order; immediate rerun applied none |
| `pnpm lint`; `pnpm typecheck` (final tree) | Pass. Initial new-test lint/type errors corrected; no application change needed |
| `pnpm build` | Pass; non-failing 555.98 kB JS bundle warning (161.08 kB gzip) |
| `pnpm test` | **145 passed**: contracts 51, API 59, web 35 |
| `pnpm test:integration` | **210 passed**, 16 files, 67.43 s; includes clean apply/rerun, rollback/reapply, role/grant, concurrency and idempotency coverage |
| `pnpm --filter @wms/api exec vitest run -c vitest.integration.config.ts tests/integration/milestone-b.int.test.ts` | **7 passed**, final focused rerun 4.23 s |
| `pnpm test:e2e` with `E2E_PORT=33489` | **13 passed**, 23.2 s; all auth, inbound, reserve-adjust and setup specs in one production application |
| `infra/db/verify-provisioning.sql` via psql in `milestone_b_e2e` | Pass: roles, database grants and combined schema |
| `git diff --check`; frozen INV-CORE path comparison to baseline | Pass; frozen migration, catalog/inventory application modules, contracts and INV_CORE_CONTRACTS unchanged |

Cross-slice traceability: [Milestone B handoff](MILESTONE_B_INTEGRATION.md). Stock, task, exception and order transitions in the seven new scenarios use production HTTP handlers; no simulated losses/freezes/task cancellation. Frozen inventory oracle composes INBOUND_INVARIANTS and ORDER_INVARIANTS. Earlier standalone slice results above remain historical evidence.

### OUTBOUND + RECOVERY — autonomous continuation (2026-12-14)

Base `8317e23` (preserved Milestone B candidate); separate `codex/outbound-recovery` worktree `/private/tmp/wms-outbound-recovery`. Node **24.24.0**, pnpm **10.34.10**, PostgreSQL **17.12**. New isolated container `wms-outbound-recovery-pg`, loopback port **55490**, databases `outbound_recovery_test` / `outbound_recovery_e2e`, browser server **33490**. Existing development databases and candidates untouched. Scope/traceability: [OUTBOUND_RECOVERY_HANDOFF](OUTBOUND_RECOVERY_HANDOFF.md).

| Actual command | Result |
|---|---|
| `pnpm install --frozen-lockfile` | Pass; no dependency/lockfile change |
| `pnpm db:migrate` twice on the newly emptied isolated E2E schema | Seven migrations applied in timestamp order; immediate rerun applied none |
| `pnpm lint`; `pnpm typecheck` | Pass on final source and added acceptance tests |
| `pnpm build` | Pass; non-failing 576.01 kB JS bundle warning (165.45 kB gzip) |
| `pnpm test` | **150 passed**: contracts 56, API 59, web 35 |
| `pnpm test:integration` | **240 passed**, 17 files, 74.95 s; includes 30 new operational scenarios, clean migration/rerun, rollback/reapply and all prior-slice regressions |
| `pnpm test:e2e` | **15 passed**, 20.8 s, all specs together against the final application |
| `pnpm test:provisioning` | **100 checks passed**, minimal/broad non-superuser and local-superuser simulations; disposable containers removed by the script. Simulation only |
| `infra/db/verify-provisioning.sql` on final isolated E2E schema | Pass: runtime roles, private schema/function grants, append-only package contents |
| `git diff --check`; frozen production inventory/catalog/migration/contract path comparison to `8317e23` | Pass; frozen paths unchanged. Test-only `insertTask` fixture now derives the real owning order from its commitment |

The new operational scenarios use actual receipt/QC/putaway, order, task, adjustment and recovery HTTP handlers and compose the frozen inventory oracle with INBOUND_INVARIANTS, ORDER_INVARIANTS and new OUTBOUND_INVARIANTS. They prove AT-01/08/10–17, including expired packed custody → restricted recovery → new receipt layer → replacement lineage → repick/repack/stage/dispatch; cancellation vs start and dispatch in both forced database-lock orders; source loss during started recovery; transactional failures after writes; append-only/scoped reference guards. New browser specs cover phone-sized partial pick/pack/stage/dispatch, aborted dispatch response followed by reload/exact retry, and cancellation with assignee stop acknowledgement, manager scanned reconciliation and physical recovery.

Earlier development failures were corrected before final results: new snapshot operation FK shape, unused package-content fields on source reconciliation, stale manager display needing explicit refresh, a staging SQL string error and new-test lint/type issues. Final green results are actual reruns, not inferred from Milestone B. Hosted/scanner/throughput validation remains unexecuted; incomplete/identity-uncertain actual-departure terminal policy remains Open (D-036), with the affected order blocked. No independent review claimed.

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

### PLAN-INTEL — autonomous implementation (2026-12-14)

Base `1c6b421`, branch `codex/plan-intel`. Node **24.24.0**, pnpm **10.34.10**, PostgreSQL **17.12**. Isolated container `wms-plan-intel-pg`, loopback **55491**, databases `plan_intel_test` / `plan_intel_e2e` / `plan_intel_migrations_test`, browser **33491**. Existing development databases and acceptance candidates untouched. Implementation evidence, not independent approval. Contracts and acceptance details: [PLAN_INTEL_HANDOFF](PLAN_INTEL_HANDOFF.md).

| Actually executed | Actual result |
|---|---|
| `pnpm install --frozen-lockfile` using pinned Node/Corepack | Pass; lockfile/dependencies unchanged. Initial sandbox DNS failure retried with network-enabled execution |
| `pnpm db:migrate` twice with the fresh isolated migration DB | All eight migrations applied in order; immediate rerun applied none |
| `pnpm lint`; `pnpm typecheck`; `pnpm build` | Pass; non-failing bundle-size warning remains |
| `pnpm test` | **157 passed**: contracts59, API63, web35 |
| `pnpm test:integration` (final candidate) | **262 passed**, 18 files, 100.81s; includes 22 new production-handler planning cases, all existing workflow regressions, clean migration/rerun and rollback/reapply/grant checks |
| `pnpm test:e2e` (final production build; browser schema emptied first) | **19 passed**, 25.5s; 4 new planning scenarios plus all 15 operational/setup/auth scenarios |
| `pnpm test:provisioning` | **100 checks passed** in disposable local containers; simulation only |
| `git diff --check`; staged diff check; frozen INV-CORE application/catalog/migration/contract path comparison to `1c6b421` | Pass; no frozen-path changes |
| Private `.env` password-value scan of all23 staged files, including URL passwords | No matches; `.env` and `.local` are not staged. Not a general secret-scanner claim |

The private-schema `infra/db/verify-provisioning.sql` also passed against the freshly migrated isolated database (roles, runtime grants, schema ownership and append-only history). Earlier full runs: 260/260 passed before the cancellation-history addition; its first run then passed260/failed1 on the stale fixture, corrected before261/261 passed. Final review added the QC-pending near-expiry exposure case; the final262/262 run includes it. No hosted, hardware, representative-throughput, CI or independent-review claim.

Coverage added:
- **AT-18:** 70 units/7 days ×7×1.2=84; available50/backlog20→shortage54; real non-dispatched historical order demand, local-midnight creation dates, completed-day windows, terminal cancellations, separately selected immutable synthetic evidence; contiguous partial/zero/missing coverage. Expired storage/picked backing becomes planning backlog without mutation or duplicate custody.
- **AT-19:** repeated SKU lines/multi-SKU order counts; one historical distinct order across SKUs, pooled multi-day worker denominator, exact workload/rates/hours/cost, actual due/overdue receiving and accepted-putaway remainder with expected inbound counted once; picked custody reduces outstanding picking; missing rates/order-size evidence produces explicit unavailable totals.
- **AT-21:** 3×1.2345=3.7035 displayed3.70; current cost versus immutable event snapshot, known subtotals and unknown quantities; production loss replay adds no exposure; later production SKU-cost edits cannot reprice losses; exact HALF UP and values above JS safe integer range.
- **AT-22:** explainable shortage/expiry/labor/capacity/deficit/discrepancy evidence and links, including near-expiry stock awaiting QC with zero eligible units explicitly labelled; two repeated recommendation reads leave balances, commitments, orders, tasks, operations and audit unchanged. Manager-only/warehouse-scoped handlers; settings retry/conflict/stale-version/audit/rollback, revocation behind warehouse lock and snapshot consistency across concurrent commits.
- **AT-23/24 applicable regression:** pending unit/weight occupancy reaches85%; partial confirmation replaces claims without increasing effective load, unknown weights remain unknown. Full inherited unit/weight enforcement and spatial roundtrip tests run unchanged.
- **Manager browser:** configures assumptions, views labelled synthetic forecast/workforce/finance and linked recommendations; preserves stale form inputs and rejects overwrite; missing history; worker denial; aborted committed settings response → reload → exact retry, one version increment.

Development failures were corrected and rerun: uppercase audit actions violated the existing lowercase dotted audit contract; inbound/SKU fixtures omitted required fields; a money fixture attempted mixed-SKU storage and was separated; a test-only UNION ordering expression needed an outer SELECT; the browser retry test removed its route handler before abort completion and now waits for the network-error state; the new cancellation-history fixture needed to reload its order version after starting work. One temporary local formatting script was linted by ESLint's project service and was removed. Actual regressions and final results are distinguished above; nothing waived.

### FINAL-ACCEPTANCE — review, remediation and final regression (2026-12-14)

Claude Code, branch `claude/final-acceptance`. Node 24.24.0, pnpm 10.34.10, PostgreSQL 17.12 in the dedicated container `wms-final-acceptance-pg` (loopback 55492; databases `fa_test`, `fa_e2e`, `fa_demo`), browser port 33492. The author of the fixes ran these checks; they are not independent acceptance.

| Commit | Executed | Actual result |
|---|---|---|
| `2e0b7db` (unmodified) | install, lint, typecheck, build; unit; integration; E2E; provisioning simulation | Pass; 157; 262; 19; 100 checks |
| `328bd7b` working tree | unit; E2E | 157; 21 |
| `328bd7b` working tree | integration | **First run: 257 passed, 13 skipped, one suite-level setup failure** in `append-only.int.test.ts`. Next six runs: 270 passed |
| `351ceaa` working tree | web unit; E2E | 36; first run 20 passed and 1 failed (the real race FA-11), then 21 passed in three runs after the fix |
| `bb2dd36` (final code) | `pnpm install --frozen-lockfile`, `lint`, `typecheck`, `build` | Pass |
| `bb2dd36` | `pnpm test` | **158 passed** (59 contracts, 63 API, 36 web) |
| `bb2dd36` | `pnpm test:integration` | **270 passed**, 19 files |
| `bb2dd36` | `pnpm test:e2e` | **21 passed** |
| `bb2dd36` | `pnpm test:provisioning` | **100 checks passed**; simulation only |
| `bb2dd36` | `pnpm demo`, then `pnpm demo:walkthrough` | Every check passed |
| `bb2dd36` working tree | `pnpm test:image` | Pass: untrusted certificate refused, eight migrations then no-op, seed, 17 smoke checks, demo setup, walkthrough, clean SIGTERM exit. Two earlier runs failed on file permissions in the new script itself |

- **Unexplained:** the setup failure above was not diagnosed. Its error text was not captured and the database log showed nothing. Seven later full runs passed. Treat it as a possible flake if CI shows it.
- **Demo reset guards:** refused for `fa_test`, for a remote host, for a second setup and for a second walkthrough.
- **Screens:** ten manager pages at 1280 px, manager at 390 px, and worker home, receipt, pick and recovery at 390 px. No horizontal overflow; readability reviewed from screenshots.
- **Not run:** CI on this branch, hosted checks, scanner hardware, other browsers, load.

### FINAL-REVIEW — Codex independent remediation check (2026-12-14)

Candidate `45daa6e`, review branch `codex/final-review`. **FAIL** for the complete candidate: new demo target-validation defect plus a demonstrated earlier Codex order-list completeness gap; the exercised cancellation/hold/task remediations passed. No production implementation changes or new decisions. Earlier Codex implementations are regression-tested/self-assessed, not independently approved by this review. [Report](reviews/FINAL_ACCEPTANCE_REVALIDATION_CODEX.md), [engineering plan](reviews/FINAL_ENGINEERING_QUALITY_CODEX.md), [commands, probe inventory and actual failures](reviews/evidence/FINAL_REVIEW_EXECUTION.md).

Isolated PostgreSQL 17.12 on **55493**, new review databases only; browser **3311**, demo probe **3312**, disposable image rehearsal **3313**. Owner's 3200/55492 resources and other worktrees untouched. Node 24.24.0, pnpm 10.34.10.

| Actually executed | Actual result |
|---|---|
| Frozen install; lint; typecheck; build | Pass; bundle warning 597.97 kB JS / 171.97 kB gzip |
| Unit suites | **158 passed** (59 contracts, 63 API, 36 web) |
| Requested final-acceptance + outbound-recovery integration suites | **38/38 passed** |
| Broad integration run with initial reviewer probes | **270/270 candidate cases passed**. Reviewer cases 9/11; 2 incorrect PACK fixtures omitted a required nullable field. Total 279 passed/2 failed; not a green full run |
| Review probes after fixture correction | **11/11 passed**. An additional pagination fixture first failed for omitted timestamps; corrected expanded file then **12/12 passed** |
| First complete browser run | **20 passed/1 failed**, new recovery-withdrawal test submitted stale version after unsynchronized refresh. Backend refusal correct |
| Unmodified failed browser case repeated | **3/3 passed** |
| Additional lost-HELD-response/reload browser probes | **2/2 passed**, status lookup and exact retry; truthful feedback and reporting preserved |
| Final complete browser run | **23/23 passed**, original tests unchanged, reviewer probes included; initial failure remains recorded |
| Final lint and typecheck including reviewer probes | Pass |
| Demo reset ordinary non-demo/nonlocal guards | Both refuse before connecting |
| Mismatched runtime/reset demo targets in disposable DBs | Defect reproduced: non-demo sentinel populated with 2 users, 3 SKUs, 10 movements, 2 orders |
| Production image rehearsal | Pass: unknown CA refused, eight migrations then no-op, seed, 17 smoke checks, setup/walkthrough, graceful SIGTERM |
| Read-only provisioning verifier on review E2E schema; frozen-path comparison; diff whitespace check | Pass |

New integration probes include downstream-finalization rollback/exact retry, loss replay/concurrency, remaining/uncertain custody, D-036 bypass refusals, STAGE unit/weight claim release, DISPATCH withdrawal/replacement and both start/cancel lock orders. Existing conservation oracles run after each. The 205-order probe intentionally asserts the observed list defect; its pass is evidence of the gap. No hosted, new CI, hardware, load or non-Chromium validation. Unchanged managed-provisioning simulation not rerun; earlier append-only setup flake not reproduced or diagnosed.

### FRV-01/02/03 remediation — author validation (2026-12-14)

Owner-authorized production remediation on `codex/final-review`, preserving review commit `d31d281`. This is **implementation-author evidence, not independent acceptance**. Scope, exact API/frontend contract and focused review requirements: [FINAL_REVIEW_REMEDIATION_HANDOFF](FINAL_REVIEW_REMEDIATION_HANDOFF.md). Original review/failure evidence remains unchanged.

Node 24.24.0, pnpm 10.34.10, PostgreSQL 17.12. New disposable container `wms-frv-remediation-pg`, loopback **55493**; `frv_test`, `frv_e2e`, two `*_test_demo` safety/sentinel DBs, separate `frv_run_demo`. Browser **3314**, launcher **3315**, image rehearsal **3316**. No owner demo or Claude worktree/database was used. Removed the review-only `.env` and owned container/tmpfs data after validation; image resources self-cleaned and test/demo servers stopped. Existing 55492/55496 containers remained running.

| Actually executed | Actual result |
|---|---|
| Initial typecheck/lint | Typecheck pass; lint failed on one unused import in the new safety test. Removed the import, then lint passed. No production-test failure hidden |
| First targeted demo-safety, order-pagination, cancellation-safety suites | **63/63 passed**, 94.38 s. Subsequently tightened matching host spelling and added the real non-demo target case; both are included in the final full run |
| Final `pnpm test` | **178 passed**: contracts 61, API 81, web 36 |
| Final `pnpm lint`; `pnpm typecheck` | Both exit **0**, including all new/renamed regression files |
| `pnpm build` | Exit **0**; bundle warning remains **598.36 kB JS / 172.11 kB gzip** |
| Full `pnpm test:integration` | **334/334 passed**, 22 files, 303.45 s: baseline 270, promoted cancellation 11, pagination 23 and demo isolation 30 |
| First full `pnpm test:e2e` after synchronization fix | **23/23 passed**, 41.6 s |
| Strengthened recovery-withdrawal browser case, real replies held behind a barrier, `--repeat-each=3` | **3/3 passed**, 24.5 s. The helper is asserted not to finish while the replies are blocked; expected picked/storage quantities must then render before cancellation |
| Final full `pnpm test:e2e` including that barrier | **23/23 passed**, 57.0 s |
| Guarded `pnpm demo`, full `demo:walkthrough`, then `pnpm demo --keep` | Harness exit **0**, walkthrough passes; keep preserves the users/sessions fingerprint and skips reset/seed/setup. Harness intentionally terminated the two long-running pnpm wrappers with SIGTERM after checks; wrapper ELIFECYCLE output is from that stop, not a successful CLI-exit claim |
| `REHEARSAL_PORT=3316 pnpm test:image` | Exit **0**: image/frozen build, unknown CA refusal, eight migrations then no-op, seed, 17 smoke checks, separate API-driven demo setup/walkthrough and graceful production SIGTERM |
| Frozen inventory/catalog/migration/policy comparison from `d31d281`; preserved original review/evidence comparison; whitespace checks | Pass; original failure history unchanged. First staged whitespace check found one extra blank line at EOF in the extracted seed-input file; removed before final check/commit |

Safety tests cover invalid runtime/migration inputs in initialization/reset/keep, both targets' existing users/sessions/schema marker unchanged, actual connected database mismatch, failure of the second connection, a real existing non-demo target, valid keep and isolated reset/seed. Pagination covers 0/1/200/205 rows and deterministic tied timestamps, filtered totals/held/cancelling/literal code search, invalid/repeated inputs, warehouse/worker/foreign access, older detail access and a read-only consistent snapshot across a concurrent insertion. The former R11 assertion expecting defective truncation is removed. No new hosted, CI, load, scanner or non-Chromium claim. No FA-09 optimization or policy change; D-036's inherited fail-closed tests pass. Manager pagination controls remain a product-UX integration obligation and require validation after integration.

### PRODUCT-UX — interface redesign (2026-12-14)

Claude Code, branch `claude/product-ux`, from `45daa6e`. Node 24.24.0, pnpm 10.34.10, PostgreSQL 17.12 in the dedicated container `wms-product-ux-pg` (loopback 55496), browser port 3496, demo port 3497. `apps/api`, `packages` and `infra` are identical to `45daa6e`. The author ran these checks; they are not independent acceptance.

| Executed | Actual result |
|---|---|
| `pnpm install --frozen-lockfile`, `lint`, `typecheck`, `build` | Pass |
| `pnpm test` | **179 passed** (59 contracts, 63 API, 57 web; 21 new in web) |
| `pnpm test:e2e`, final code | **27 passed**. Three runs just before the last small edits also passed |
| `pnpm test:e2e`, first run with the new tests | 25 passed, 2 failed. One was a wrong locator in a new test; the other is explained below |
| `pnpm test:integration`, eight runs | **Six runs: 270 passed. Two runs: 269 passed, 1 failed**, the same test both times |
| `pnpm demo`, `pnpm demo:walkthrough` | Every check passed |

- **Integration failure (diagnosed, not changed):** "maps a deadlock to a retryable 503" in `command-kernel.int.test.ts` assumes PostgreSQL aborts the command. In the captured run PostgreSQL aborted the test's own transaction instead, as it can when the command's deadlock check runs before that transaction starts waiting. The test needs a fixed victim, for example through `deadlock_timeout`. It does not show a product defect.
- **Browser failure (fixed):** the recovery test requested a cancellation before its refresh had finished, and the server correctly refused the old version with 409. "Refresh order" now reports when it is busy, and the test waits for it.
- **New browser tests** (`tests/e2e/product-ux.spec.ts`): the request key is reused after a drawer is closed on a lost answer; drawer focus and Escape; overview stock figures against the API; overview links to filtered lists; old and new values in the audit trail; phone menu and no sideways scrolling on 14 manager pages at 390 px.
- **Screens inspected:** manager pages at 1440 px, the overview and menu at 390 px, and worker screens at 390 px, including recorded, held and unanswered confirmations.
- **Not run:** provisioning simulation, image rehearsal, CI, hosted checks, scanner hardware, screen readers, other browsers.

### PRODUCT-UX — independent Codex review (2026-12-14)

Exact source `8d80cc05962ab1ad80d026e5b2915a18fd47e05f`, baseline `45daa6e`, branch `codex/ux-review`. New isolated PostgreSQL 17.12 container `wms-ux-review-codex-pg`, loopback 55507; databases `ux_review_test` / `ux_review_e2e`, HTTP 33507. Node 24.24.0 / pnpm 10.34.10. Other worktrees and running databases untouched. No application changes.

| Executed | Actual result |
|---|---|
| Frozen offline install; lint; typecheck; build | Pass; initial build failed with host ENOSPC, retry passed |
| `pnpm test` | **179 passed** (59 contracts, 63 API, 57 web) |
| `pnpm test:integration` | **270 passed**, 19 files; deadlock test passed, no investigation/remediation |
| `pnpm test:e2e` | **27 passed**; original assertions compared with baseline, no meaningful scenario removed |
| Temporary focused browser probes | **8 passed**: exact drawer retry, three unsafe changed/navigation/reload retries, pending order lock bypass, 100/80/30 plus restricted/unidentified stock, worker navigation recovery, incorrect cancelled-loss message |
| Additional accessibility probe | **1 passed**: keyboard tabs work but Inventory panel label targets are missing |

Probe passes reproduce observed defects; they are not acceptance passes. First sandboxed integration attempt was blocked by EPERM before running tests. Review-probe setup initially had a relative config-path error and an incorrect fixture endpoint, corrected before the recorded final runs. Lint rejected the temporary TypeScript probes outside the project's tsconfig; these were archived as text and lint rerun without them. Full logs, source and screenshots: [independent report](reviews/PRODUCT_UX_REVIEW_CODEX.md). Verdict **FAIL**, UX-01–03 required; D-038 approval deferred recommendation. Integration with `b3b0119`, order pagination, hosted/CI/image/provisioning, hardware and screen-reader validation are not covered.

### RELEASE-INTEGRATION — combined validation (2026-12-15)

Claude Code, branch `claude/release-integration`, code `33ef0d0`. Node 24.24.0, pnpm 10.34.10, PostgreSQL 17.12 in the dedicated container `wms-release-integration-pg` (loopback 55497), ports 33700–33702. The author ran these checks; they are not independent acceptance.

| Executed on `33ef0d0` | Actual result |
|---|---|
| `pnpm install --frozen-lockfile`, `lint`, `typecheck`, `build` | Pass |
| `pnpm test` | **210 passed** (61 contracts, 82 API, 67 web) |
| `pnpm test:integration` | **335 passed**, 22 files, 140 s |
| `pnpm test:e2e` | **43 passed**, 1.1 min |
| `pnpm test:provisioning` | **100 checks passed** (simulation) |
| `pnpm test:image` | Pass |
| `pnpm demo`, `pnpm demo:walkthrough` | Every check passed |
| Login in Chromium with the configured `.env` accounts | Manager and worker reach their workspace, no page errors |

**Earlier runs and failures**

| Code | Result | Cause |
|---|---|---|
| `eb1d106` | 335 integration, provisioning and image passed. **Browser: 30 passed, 1 failed** (`reserve-adjust`) | The new order search was labelled "Search order code". The test's "Order code" also matched it and filled the wrong field while the list was still on screen. The search is now labelled "Search orders" |
| Order paging, before commit | 2 browser tests failed | One real defect: two quick filter changes lost the first. One old assertion about the "On hold" tab. Both corrected |
| First provisioning attempt | The test database stopped with an I/O error | Probably a full disk; Codex recorded one on this machine at the same time. Passed after the container was recreated |

**New tests**
- `order-pagination.spec.ts` (2): 205 orders created through the API. Every order is reachable by page, filter and link, including the oldest cancelling and held ones.
- `pending-recovery.spec.ts` (12): based on Codex's reproducers. The server commits, then the answer is dropped. Five units stay five after staying on the page, navigation and reload. Removal, identification, a second tab, orders in both directions and the order list are covered. Cancellation is checked with lost and with returned goods.
- `command-kernel.int.test.ts`: the deadlock test is now two tests with a fixed victim. They passed 25 of 25 repeats on an idle machine and 15 of 15 under CPU load. Removing the production mapping makes the test fail, as it should. The old version failed in 2 of 8 full runs on `claude/product-ux`; that record stands.

**Not run:** hosted checks, scanner hardware, screen readers, other browsers, load.
**CI:** GitHub Actions passed on `b619d80`, the first push of this branch: lint, typecheck, build, unit, integration, provisioning and browser tests ([run](https://github.com/tsharma98/warehouse-management-system/actions/runs/49364574294)). Passed again on `b69532f` after Codex's documents were added ([run](https://github.com/tsharma98/warehouse-management-system/actions/runs/49366322075)).

**Codex's original UX probes** on `33ef0d0`: 2 control probes passed; 7 defect probes failed, as expected after the corrections. What each failure proves: [handoff](RELEASE_INTEGRATION_HANDOFF.md).

### SUBMISSION-READINESS — rehearsals (2026-12-15)

Claude Code, documentation only. The application is still `33ef0d0`, so the unit, integration, browser, provisioning and image suites were **not** run again. Everything below ran locally on one Mac.

| Executed | Actual result |
|---|---|
| 15-minute demo, scripted in Chromium: manager at 1440 px, worker at 390 px, fresh data | Passed. The figures in [DEMO](DEMO.md) are those shown on the screens. Earlier attempts stopped on errors in the script, not in the app |
| 30-minute demo, same setup, fresh data | Passed |
| README quick start: clean clone of `75cd9e0`, unchanged example passwords, new database container, other ports | Passed, then `pnpm demo:walkthrough` passed. The dependencies came from the local pnpm cache |
| `pg_dump` as `wms_migrator`, restored into an empty local database | Row counts matched in the seven tables compared, the privilege check passed, and the runtime role was refused a direct stock update |

**Not proven:** anything hosted, a restore on Supabase, the spoken length of the demos.

### Release convergence — documentation consolidation (2026-12-15)

Existing `codex/ux-review` checkpoint `991df71`; source review/report `277ec3f` remains unchanged. Owner authorizes publishing this existing branch. Earlier standards checkpoint `7dc4a2af761d399ea959f6586f2b016ae1b1ad8f` (from `b3b0119`) is preserved locally; only adapted recommendations and unchanged historical evidence are copied here. No formatter package/config/script, application, test, migration or policy change is imported.

Actual checks: current documentation links resolve; 14 copied historical evidence logs and the original standards handoff match `7dc4a2a` byte-for-byte; the original UX report/evidence and application/config/test paths are unchanged from `991df71`; `git diff --check` passes. No application suites rerun for this documentation-only update. UX results remain 179 unit / 270 integration / 27 browser plus 8+1 focused probes against `8d80cc0`. Historical engineering 178/334/23 results belong to its different b3b0119-based checkpoint, including recorded setup/debug failures, and are not consolidated-candidate acceptance.

[Convergence provenance/remaining work](RELEASE_CONVERGENCE_CODEX.md), [engineering historical evidence and future scope](ENGINEERING_STANDARDS_HANDOFF.md). Ordinary non-force branch publication and exact remote-head verification are authorized; final publication SHA is reported at completion. Integrated-candidate UX revalidation and open-PR incorporation checks remain outstanding, with Claude owning consolidated release completion/PR preparation.

### FINAL-REMEDIATION — RV-01 to RV-04 (2026-12-15)

Claude Code, code `c4f338b`. Separate clone, dedicated disposable PostgreSQL 17.12 container, Node 24.24.0. The author ran these checks; they are not independent acceptance.

| Executed | Actual result |
|---|---|
| `pnpm install --frozen-lockfile`, `lint`, `typecheck`, `build` | Pass |
| `pnpm test` | **212 passed** (61 contracts, 82 API, 69 web) |
| `pnpm test:integration` | **335 passed**, 22 files |
| `pnpm test:e2e`, new database | **51 passed**, 1.2 min |
| The 8 new browser tests on the web code of `3f55ebe` | **8 failed**, as they should |
| The 17 probes of the [revalidation](reviews/FINAL_RELEASE_REVALIDATION_CLAUDE.md), adapted to the corrected screens | **17 passed** |
| All stock recomputed from the ledger, after the probes | 94 balances, 0 differences, 0 negative |
| `pnpm test:image` | Pass |

**New tests** (`pending-recovery.spec.ts`, names start with the finding): refusals before the key lookup (400, 401, 403, 404), an ended session, another manager with Retry, with Check status and with a new command, two tabs with Check status and with Retry, and a lost gain in tabs opened before and after the loss.

**Earlier runs and failures**

| Run | Result | Cause |
|---|---|---|
| First browser run | 43 passed, 8 failed | Three older tests checked the request before it was sent; they relied on the banner text. One new test changed the user before the page had loaded. The other four did not fail again on a new database; two of them read only the first page of stock, and this database was full of earlier runs |
| Second browser run, new database | 46 passed, 5 failed | A first repair of the banner check in the tests was wrong |
| First probe run | 12 passed, 5 failed | Probes that still expected the old behaviour, the old storage or an account that the new database does not have, and one that ended before its retry did |

**Not run again:** provisioning simulation (SQL and scripts are unchanged). **Not tested:** hosting, scanner hardware, screen readers, other browsers, load.
**CI:** GitHub Actions passed on `c4f338b`, for the push ([run](https://github.com/tsharma98/warehouse-management-system/actions/runs/49379230414)) and for pull request #8 ([run](https://github.com/tsharma98/warehouse-management-system/actions/runs/49379241752)). The walkthrough of the demo also passed on it later the same day.

### VISUAL-WMS — visual interface (2026-12-15)

Claude Code, branch `claude/visual-wms`. Own worktree, dedicated disposable PostgreSQL 17.12 container, Node 24.24.0. The author ran these checks; they are not independent acceptance.

| Executed | Actual result |
|---|---|
| `pnpm lint`, `typecheck`, `build` | Pass |
| `pnpm test` | **241 passed** (61 contracts, 82 API, 98 web) |
| `pnpm test:integration` | **335 passed**, 22 files. Run on `0ddbd27`; API, contracts and database are the same as in `c4f338b` |
| `pnpm test:e2e`, new database | **59 passed**, 1.4 min |
| Text contrast, measured in Chromium | 11 manager screens at 1440 and 390 px, and the worker queue and task: all text at least 4.5:1 (large text 3:1) |
| Sideways scrolling at 390, 768, 1024 and 1440 px | None. Wide tables scroll inside their panel |

**New browser tests** (`visual.spec.ts`): the floor plan with the keyboard only; figures on the plan and in inventory against the API; loading, a failed read and an empty warehouse; one entry per problem; one warehouse only, and no access for a worker; the account of a cancelled order; the position of every result of *Confirm* at 390 × 844 and 360 × 640.

**Earlier runs and failures**

| Run | Result | Cause |
|---|---|---|
| Order and delivery screens | 50 passed, 1 failed | A defect in this change, found by an existing test: the inventory tab got the focus before it was selected. A first correction did not help; the second one did, 15 of 15 repeats |
| First run with the new tests | 57 passed, 2 failed | The same defect, and a wrong field name in a new test |
| Next run | 58 passed, 1 failed | A new test read the position of a message while it moved after a reload. The test now waits |
| First contrast measurement | 1 colour too pale (2.63:1) | Zeros in tables, also in the release candidate. Corrected here |

**Not tested:** screen readers, other browsers, scanner hardware, a warehouse with hundreds of locations, load, hosting. **Not run again:** provisioning simulation and image rehearsal.

### VISUAL-QA — author check of the visual interface (2026-12-15)

Application code `83e495c`, not changed. Chromium, disposable PostgreSQL 17.12. Details: [VISUAL_QA_REPORT](VISUAL_QA_REPORT.md). The unit, integration and browser test suites were **not** run again, because no code changed.

| Check | Result |
|---|---|
| Figures on screen against separate SQL, standard demo | 350 compared, 0 different |
| The same, busy warehouse with 247 locations | 9,254 compared, 0 different |
| The same, standard demo after the walkthrough | 350 compared, **2 different**: picked goods of a delivery counted as waiting for putaway (VQ-04) |
| Control test with wrong expected values | 147 of 350 fail, as intended |
| Putaway of goods already picked, through the screen | Refused by the server, no task created |
| Walkthrough in [VISUAL_DEMO](VISUAL_DEMO.md), scripted | All steps and figures as written |
| Slow and failing server on 7 screens | Progress, then error with *Try again*; no false zero |
| Text contrast on 15 further views | At least 4.5:1 (large text 3:1) |
| Sideways scrolling, all screens, 1440 and 390 px | None |
| Order release and staging with more than 200 locations | **Fail:** no place can be chosen (VQ-03) |
| Proposed delivery date between 00:00 and 05:30 in India | **Fail:** yesterday (VQ-05) |

The first version of the comparison script reported 52 differences. All were reading errors in the script; they were corrected and every comparison was run again.

### FINAL-DELIVERY — corrections and final candidate (2026-12-15)

Application code `c226022`. macOS, Node 24.24.0, Chromium, disposable PostgreSQL 17.12. Run by the author; not an acceptance.

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass |
| `pnpm test` | **253 passed** (61 contracts, 86 API, 106 web) |
| `pnpm test:integration` | **336 passed**, 22 files. Run just before the commit; only web files and one browser test changed after it |
| `pnpm test:e2e`, new database | **65 passed**, 1.6 min |
| The new browser tests on the old screens (`9fdde30`) | 6 of 6 tests for the corrections fail, as intended; the 8 others pass |
| Figures on screen against separate SQL | Busy warehouse 9,371, standard demo 388, after the walkthrough 417: **0 different**. With wrong expected values: 157 of 420 fail |
| `pnpm demo`, `pnpm demo:walkthrough`, then [VISUAL_DEMO](VISUAL_DEMO.md) by script | All steps and figures as written |
| The 15-minute [demo](DEMO.md) by script: receiving to dispatch, lost answer, refused order, planning | All figures as written. Two attempts stopped on mistakes of the script |
| Location lists with 247 locations | Packing 4, staging 4, recovery 247, gain 247, loss 217 of 217 |
| Proposed delivery date at 03:38 in India | 15 December, the warehouse's date; UTC had the 14th |
| Height of the control tower, 1440 px | 2,134 px (before: 8,455); standard demo 1,589 (1,719) |
| Slow and failing server on 7 screens | Progress, then error with *Try again*; no false zero |
| Text contrast, control tower (all groups open) and new delivery, 1440 and 390 px | At least 5.7:1 |
| Sideways scrolling, all screens, both warehouses, 1440 and 390 px | None |
| `pnpm test:provisioning` | 100 of 100 pass. Simulation only |
| `pnpm test:image` | Pass. Not a hosted check |
| Managed provisioning, migration and `pg_dump` with `psql` from Docker | Pass, local, without TLS |
| GitHub Actions | Pass ([run](https://github.com/tsharma98/warehouse-management-system/actions/runs/49406048305)) |

**New tests.** Unit: ranking with 51 nearly full places and 4 expired products, the same result for any input order, groups keep every entry, zone totals, states and actions of received goods. API: business date from 18:29:59 UTC to 00:00 UTC for a warehouse in India and one in UTC. Browser: proposed date on devices in three time zones; no date if it cannot be read; picked goods in a delivery, also when the stock record cannot be read; release, staging, recovery and adjustment with more than 200 locations.

**Earlier runs and failures:** 13 passed and 1 failed in the first run of `visual.spec.ts`: the new test read the lines of a delivery from the wrong answer. The test was corrected, not the application. One script run compared with the wrong demo server and was repeated.

**Not tested:** hosting, scanner hardware, screen readers, browsers other than Chromium, load, real users. RV-02 was not investigated.

### ASSESSMENT-DELIVERY — local assessment instance (2026-12-15)

Claude Code. A startup check, not a regression run: the application is unchanged from `c226022`.

| Check | Actual result |
|---|---|
| `pnpm build` on a tree whose `apps`, `packages` and `infra` equal `c226022` | Pass |
| New PostgreSQL 17.12 container, loopback only, its own volume; `pnpm demo` against its `wms_demo` | 8 migrations, seeded, "Demo ready". No existing database was reset |
| Sign-in through the API as `manager` and as `worker`, from `localhost` and from the machine's network address (that origin added to `APP_ORIGINS`) | 200, and `/auth/me` names Demo Manager and Demo Worker |
| Chromium sign-in: manager at 1440 px, worker at 390 px, both addresses | *Control tower* and *My tasks* render. The overview shows 72 / 62 / 10 / 3, as in [DEMO.md](DEMO.md) |

**Not tested:** access from a second physical device, so the macOS firewall's effect is unknown. RV-02 was not investigated.

### ASSESSMENT-STAGING and RELEASE-SAFETY-01 (2026-12-15)

**Owner-reported, not run by Claude Code:**
- The assessment staging is deployed: frontend and backend on Railway, Supabase PostgreSQL, from `claude/visual-wms` at `c226022`, with synthetic data only.
- Supabase provisioning succeeded.
- No result of the individual hosted checks (verifier after migration, pooler, TLS `verify-full`, `TRUST_PROXY`, smoke test, first backup) has been reported to the repository. They stay unrecorded here rather than assumed.

**RELEASE-SAFETY-01** is a documentation-only design assessment ([report](RELEASE_SAFETY_01_ASSESSMENT.md)). It ran no tests and changed no application code. Its acceptance criteria (§8 of the report) apply to a future implementation. RV-02 was not investigated.


### FINAL-UX — UX-01 camera scanning and UX-02 visual refinement (2026-12-15)

Claude Code, Node 24.24.0, macOS, Chromium (Playwright). The application code is `4c01b83` (UX-01 `963e84f` + `cdb50d5`, UX-02 `4c01b83`). State-changing browser tests ran only on local databases: the shared `ri_e2e` test database, and two **new** databases (`fresh_e2e`, `final_e2e`) in a throwaway container. The hosted staging database was not used.

| Check | Actual result |
|---|---|
| `pnpm lint`, `pnpm typecheck` (including `tests/e2e`), `pnpm build` | Pass |
| Unit tests (`pnpm test`) | 61 contracts, 86 API, **160 web**: 307 in all, was 253 on `c226022`. 54 are new: 17 scanner and 37 label tests |
| New scanner unit tests | 17: one result per session, repeated frames ignored, camera released on result, close, double close and a start after close, permission and device errors mapped, labels with several values refused |
| New label unit tests | 37: the Code 128 table equals ZXing's reader table symbol by symbol; all 17 demo codes appear in `apps/api/scripts/demo.ts`; **every Code 128 and QR label decodes with ZXing** to its code |
| New browser tests (`camera-scan.spec.ts`), fake camera playing a generated Code 128 video | 2 pass (also 2 repeated runs): the camera fills only the chosen field and focuses it, no confirm request is sent, the video element is gone, and only Confirm records the receipt; a refused camera explains itself and typing still works |
| Full browser suite, UX-01, shared `ri_e2e` | 65 passed, 2 failed (`reserve-adjust` ×2) |
| Full browser suite, UX-02, shared `ri_e2e` | 63 passed, 4 failed (`reserve-adjust` ×2, `inbound`, `pending-recovery` navigation) |
| Same four, cause | Each looks for a newly created record in the first page of a list, and the reused database had grown past it (419 balances; lists page at 50). **All four pass on a new database.** Not caused by these changes; the tests were not changed |
| Full browser suite, UX-02, new `fresh_e2e` | 66 passed, 1 failed: the camera permission test depended on a task from another test. Corrected in `cdb50d5`, then 2 of 2 runs pass |
| Full browser suite, committed `4c01b83`, new `final_e2e` | **66 passed, 1 failed:** `visual.spec.ts:149`, the control-tower attention list. It passed in the previous full run, and passes **3 of 3** run alone. **Intermittent.** Not shown to be caused by UX-02, and not shown to be unrelated |
| Rendered text contrast (13 manager and worker screens, 1440 and 390 px) | 2,311 text elements, **0 below 4.5:1** (3:1 for large text). Gradients, disabled controls and hidden elements are skipped |
| Token pairs (computed) | Semantic pairs 5.14–6.27:1; primary text and focus ring 5.13:1; input boundary 3.16:1 on cards and **3.00:1 on the workspace (the minimum)**; sidebar text 7.25–11.19:1 |
| Before/after screenshots | 27 + 27 at 1440×900, 1280×800 (control tower), 390×844 and 375×812: [before](screenshots/ux02/before/), [after](screenshots/ux02/after/). "Before" is UX-01, which differs from `c226022` only by the camera buttons |
| Demonstration labels | `docs/demo/demo-labels.html`, 17 labels, rendered and checked in Chromium |
| CI on `963e84f` (UX-01) | **Failure** in `pnpm test:e2e` (run 49549231178). The logs need a GitHub sign-in, so the failing test is unknown. The fresh-database failure that `cdb50d5` corrects matches it |
| CI on `4c01b83` (UX-01 + fix + UX-02) | **Success** (run 49551892308): lint, typecheck, build, unit, integration, provisioning and browser tests on a clean database |

**Not tested:**
- **iPhone Safari over hosted HTTPS** (camera, rear camera choice, decoding from the MacBook screen and from paper, the V09 date fix). This is mandatory for acceptance and **pending the owner**.
- WebKit or Safari in any form, Android, hardware scanners on a device, screen readers, and the 336 API integration tests locally (no API change; CI runs them).
- Optional visual items V10–V13 were not built.

### UX-03 — Control tower refinement and 3D floor plan (2026-12-15)

Claude Code, Node 24.24.0, macOS (Apple M1). Branch `claude/visual-wms-3d` from `cce5d4b`: UX-03A `6f82018`, UX-03B `30d795a`, UX-03C `cb4b8d7`. State-changing browser tests ran only on local databases in a throwaway container. No hosted database was used.

| Check | Actual result |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass on each increment and on the final tree |
| Unit tests (`pnpm test`) | 61 contracts, 86 API, **180 web** (was 160 at `cce5d4b`): 327 pass |
| New layout tests (`layout3d.test.ts`, 12) | Every location placed exactly once. Same layout for any input order. In → Storage → Out order. Levels stack and bays sit side by side. Fallback with no aisle, rack or level. Duplicate positions do not overlap. Floor areas, empty zones, an empty warehouse, locations of unknown zones left out. 205 places wrap into runs. **2,000+ locations without overlap in under 500 ms** |
| New mode tests (`view-modes.test.ts`, 8) | Fill and sentence per mode (utilization, held, work, product, failed task source). Every fill has a 2D class and a 3D colour. The WebGL check returns false on no context or a throw |
| New browser tests (`spatial.spec.ts`, 9, fresh fixture zone) | **9 pass.** The cases: every location drawn with its API state. Click selection, with details and drill-down links shared with the table drawer. Keyboard move, select, clear, zoom and reset. Held, work and product modes. An empty zone, inactive places and the zone filter. No WebGL. A renderer that fails to start, and a lost context, each with Try again. **20 view round trips with one canvas and no leaked context.** A 300-place zone selectable from the keyboard |
| Control tower (`visual.spec.ts`, more than 200 locations) | Extra checks pass: the card leads with "units stored", has a "Location utilization" section and never shows "% of the zone" |
| Full browser suite on a **new** database (`v3c_e2e`) | **76 passed, 0 failed** (2.9 min; 67 existing + 9 new). This includes UX-01 camera scanning (2 of 2) and the control-tower test that was intermittent in FINAL-UX. The run was on the UX-03C tree before its last change: the label of a selected place now gives way to its tag. After that change `spatial.spec.ts` passed 9 of 9 again |
| Demo warehouse | 9 locations in 5 zones: all drawn and selectable. Held stock (3 unidentified at RCV-01), the open exception and active work show in 3D as in 2D |
| Generated large warehouse (local `v3_big`, API-created) | 18 zones, 1,395 locations, 2 inactive, so **1,393 drawn**. One zone has no aisle, rack or level data and is drawn with the fallback geometry; one zone is empty. Checked by screenshot: the modes, a zone filter and a selected location. Selection of every place at this scale is covered by the 300-place browser test and the layout tests. The generator script is not in the repository |
| 3D performance, 1,393 places, Chrome 159 headed (Apple M1, Metal), 3 runs | Ready in 1,372, 871 and 857 ms. 90-step pan: frame p50 16.7 ms, p95 17.6 ms (60 fps). One 251 ms frame on the first run only. JS heap about 30 MB |
| Same, Chromium 160 headless (SwiftShader, no GPU) | Ready in 2,108, 1,293 and 1,359 ms. Frame p50 33–117 ms, p95 150–183 ms (about 9 fps). **Usable but slow without a GPU** |
| Demo warehouse, Chrome headed | Ready in 243–1,322 ms, 60 fps |
| Bundle | Main 740.20 → 763.05 kB (215.40 → 222.26 kB gzip). 3D chunk 949.99 kB (250.35 kB gzip), loaded only by the 3D view |
| Screenshots | Control tower [before](screenshots/ux03/before/) and [after](screenshots/ux03/after/), at 1440 and 390 px. In `after/` as well: the 3D demo overview, the IN zone in each mode and with a selection, the large warehouse in each mode, a zone selection and its control tower, the 390 px phone view, the no-WebGL fallback, and the retained 2D plan and table. Captured in headed Chrome |

**Not tested:** Safari or WebKit in any form, Firefox, phones and tablets (390 px was checked only in desktop Chromium), screen readers, the API integration tests locally (no API change; CI runs them), and text contrast of the new screens. CI ran after this record was committed, so its result is not recorded here.

**UX-03A-R1, control tower redesign to the owner's specification (2026-12-15)**, on `claude/visual-wms-3d` after `89bdf8b`:

| Check | Actual result |
|---|---|
| Rounding defect found while testing (`a1fc475`, separate commit) | `(57 / 100) * 100` is 56.99…, so 57 of 100 units read "56%", and 110 of 100 read "111%". Fixed by multiplying first. A new unit test covers it |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass. Main bundle 768.29 kB (223.64 kB gzip) |
| Unit tests | 61 contracts, 86 API, **183 web**: 330 pass. New: location rows in pressing order with their own utilization, the location types and shared capabilities, and the rounding fix |
| Browser tests `visual`, `product-ux`, `spatial`, `camera-scan` on a **new** database (`v3r1_e2e`) | First run: **30 passed, 1 failed**. The failure was `visual.spec.ts:149`, the test already recorded as intermittent in FINAL-UX: a "Show all" group vanished when the task list finished loading. That test alone: 5 of 5. Second run of all four files: **31 passed, 0 failed** |
| Screenshots | [r1/](screenshots/ux03/r1/) at 1440×900, 1280×800, 1440 full page, the 1,393-place warehouse at 1440, and 390 px. The 1280 and 1440 shots were retaken after the zone type line was allowed to wrap. **Accepted by the owner** |


### FINAL-DELIVERY-01 — Assessment submission (2026-12-15)

Claude Code, 2026-12-15 to 16. Application **`c0e8b48`** (the code on `assessment/final`; later commits there are documentation only). Local machine: macOS, Node 24.24.0, pnpm 10.34.10, Docker PostgreSQL 17.12, Playwright Chromium. Every database below was created new for the run. No code was changed for or after these runs.

**Author automated tests on `c0e8b48`.**

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass |
| `pnpm test` (unit) | **330 passed**: contracts 61, API 86, web 183 |
| `pnpm test:integration` (real PostgreSQL) | **336 passed** in 22 files |
| `pnpm test:e2e`, first full run (`v3final_e2e`) | **75 passed, 1 failed:** `camera-scan.spec.ts:89`. The synthetic label was never decoded within 20 s; the field stayed empty. The other camera test (a refused camera) passed |
| `camera-scan.spec.ts` alone, `--repeat-each=3`, same database | **6 passed, 0 failed** |
| `pnpm test:e2e`, second full run (new `v3final2_e2e`) | **76 passed, 0 failed** (2.9 min) |
| Provisioning simulation, image rehearsal | Not rerun: `infra/`, the Dockerfile and the lockfile have not changed since `c226022`, where they passed (FINAL-DELIVERY above) |

**Reading.** The camera test is **intermittent** in a full local run: 1 failure in 2 full runs, 0 in 6 runs alone. It also passed in the UX-03C full run (76 of 76) and in CI on `c0e8b48`. Cause not investigated: this milestone allows no code change. One observation for whoever does: the generated test label is 176 modules × 4 px = 704 px wide in a 640 px video frame, so its quiet zones are cut to about 2 modules. This is in the test fixture, not the application. An earlier invalid rerun (a filter that was not applied, on a used database, 72 passed and 4 failed) is not counted.

**CI.** GitHub Actions success on `c0e8b48`: runs 49597549071 and 49598460488. On `be8fe81`: run 49593231181.

**Hosted application (`https://mywarehouse.up.railway.app`).**

| Kind | Who | Result |
|---|---|---|
| Read-only identity check | Claude Code | The page loads `index-C4uz5w0p.js` and `index-BrcBbUtD.css`, the same content-hashed files that a local build of `c0e8b48` produces. `/api/v1/health` returns `{"status":"ok"}`. The API revision cannot be read this way |
| Signed-in smoke test (`apps/api/scripts/smoke.ts`) | — | **Not run** against the hosted application |
| Workflow | Owner | Full inbound-to-outbound lifecycle. Physical identified inventory reconciled to exactly 98 units, milk to exactly 26 units (owner-reported) |
| Camera scanning on a phone | Owner | Works (owner-reported). Formats, lighting and failure modes tried were not recorded |
| Visual | Owner | Control tower and 3D view approved |

**Not done:** independent review of UX-01 to UX-03; RV-02 validation; Safari or Firefox automated runs; accessibility audit; load test on the hosted application.

### REPLENISHMENT — experimental extension (2026-12-16)

> Branch `claude/replenishment` from `v1.0.0-assessment` (`f4fbd7d`); **not the submission**. Isolated environment: docker project `wms-replenishment`, PostgreSQL 17 on port 55541 (`wms_test`, `wms_e2e`, `wms_demo`), app ports 33820–33822. Node 24.24.0. Author's validation; not independent acceptance.

| Check | Result |
|---|---|
| Baseline `f4fbd7d` before any change | `pnpm -r build` pass; integration 22 files, **336 passed** |
| Integration after REP-04 (`7a584be`) | 26 files, **370 passed**, 0 failed (the 336 existing plus 34 new: config 9, planning 12, execution 8, outbound 6) |
| Replenishment suites rerun | config + planning + execution 28/28 twice in a row; outbound 6/6 after the last test edit |
| Unit (`pnpm test`) | contracts 61, api 86, web 185 (including 2 new replenishment and 1 updated navigation test): **all passed** |
| Lint (`pnpm lint`), typecheck (`pnpm typecheck`, including `tests/e2e`), build (`pnpm -r build`) | exit 0 |
| Browser, new spec alone | 2/2 passed |
| Browser, full suite | **Run 1:** 77 passed, 1 failed. The new spec read the strategy button before the page had loaded, so it never switched strategy; fixed by waiting for either button. **Run 2,** on the same, now reused database: 75 passed, 3 failed (`inbound.spec.ts:53`, `reserve-adjust.spec.ts:49` and `:134`). Their fixtures fell off the first page of lists that had grown across three runs; `inbound` ran before the replenishment spec. **Run 3,** on a freshly reset `wms_e2e` schema: **78/78 passed** (76 existing + 2 new) |
| Demo | `pnpm demo` then `pnpm demo:replenishment` on `wms_demo`: fixture created as described in [REPLENISHMENT_HANDOFF](REPLENISHMENT_HANDOFF.md) §4. The assessment's `pnpm demo:walkthrough` then **passed in full** on the same database with dedicated picking enabled |
| CI (GitHub Actions `CI`) | `f46785f` success (run 49627659588); `5bbfa1a` success (49629417618); `7a584be` cancelled by `cancel-in-progress` when `6f6590c` was pushed (its code is in `6f6590c`). `6f6590c` **failure** in the browser step only (49631916253); every other step passed. The job log needs authentication and was not read. The likely cause is the page-load race in the new spec, which failed the same way locally. `9574692`, with the fix, **success** (49634334482), browser step included |

Coverage against the owner's acceptance scenarios:

| # | Scenario | Where |
|---|---|---|
| 1, 14 | Existing direct picking and existing flows unchanged | outbound "direct picking is unchanged"; 336 existing integration and 76 existing browser tests; assessment demo walkthrough |
| 2 | Pick face and reserve configuration | config suite; browser spec |
| 3, 4 | Min triggers; demand above min triggers | planning "min-max…", "demand above min…" and "both triggers…" |
| 5 | Incoming work prevents duplicates | planning "incoming…"; replay and concurrent-plan tests; browser "Create planned work" |
| 6 | Source and destination constraints | planning FEFO/held/expired, NO_ROOM, capacity lowered; execution expired-source and blocked-destination |
| 7, 8 | Automatic assignment; no eligible worker | **Not on this branch** (Codex, AUTO-01/02). Integration contract: handoff §2 |
| 9 | Worker executes | execution suite; browser spec (phone viewport) |
| 10 | Traceability and conservation | execution "works an assigned task in parts…" (movements, lot, audit trail, physical total); invariant oracle after every test |
| 11 | Dependent picking only when stock is available | outbound "an order beyond the pick-face stock waits…", FIFO, "cannot be served…" and concurrent-reservation tests |
| 12 | Manager inspection and overrides | manager page (plan, tasks with assign, cancel and close short, waiting orders); execution cancel and close-short tests |
| 13 | Shortages and invalid configuration explicit | config refusals; planning shortage/PARTIAL/NO_ROOM explanations; oversized-line flag |

## AUTO-01/02 — Codex, 2026-12-16 (actual local executions)

Baseline `f4fbd7dbb1d1a894cc460689d0a01ddf5e29d854`; isolated `wms-auto-assignment` Docker container/volume, PostgreSQL 17.12 on 55521, separate `_test`/`_e2e` databases; app ports 3151 (browser) and 3251 (demo). Author verification only; independent acceptance pending.

| Executed check | Actual result |
|---|---|
| Frozen-lockfile installation, Node 24.24.0 / pnpm 10.34.10 | Pass; no dependency/lockfile change |
| `pnpm test` | **335 passed**: 61 contracts, 91 API (5 new policy/boundary tests), 183 web |
| `pnpm test:integration` full regression run | **361 passed**, 23 files, 200.41 s; includes 24 assignment cases and 1 existing-member upgrade/default regression |
| `pnpm test:e2e` full production-build Chromium run | **78 passed**, 3.5 min; includes 2 new assignment UI scenarios |
| `pnpm test:provisioning` | **100/100 passed**, disposable managed-provider simulation; no hosted validation |
| `pnpm build` | Pass; existing large-chunk warning remains |
| `pnpm typecheck` | Pass for contracts, API, web and browser tests |
| `pnpm lint` | Pass after typed-boundary/async-function corrections |
| Final focused checks after the availability variant and sequential transaction-read corrections | 24 assignment integration tests and 2 assignment browser scenarios passed; final typecheck/build passed |
| Vite worktree isolation smoke | 5251 server served `/api/v1/health` through the 3251 API: `{"status":"ok"}`; dev/demo servers stopped after rehearsal |
| Isolated `pnpm demo` startup | Pass: 9 migrations, synthetic setup, API on 3251 |
| Desktop/phone Tasks screen inspection | Inspected at 1440×1100 and 390×844; no document overflow at 390 px |

Coverage maps the owner's scenarios: manual defaults/override (1,9), creation and availability triggers (2), workload and stable IDs (3,7), user/membership/warehouse/provider eligibility and availability (4,5), retained queue/explanations (6), assigned/started/exception preservation (8), operation-linked candidate/workload audits and exact replay (10), manager/worker browser and complete existing regressions (11). Additional real PostgreSQL barriers exercise concurrent auto/manual passes, availability withdrawal and user deactivation; unexpected provider/callback failure rolls back original effects and assignment/audit atomically. Frozen sources, blocked locations and held outbound work remain queued. Unblocking via a production lifecycle command triggers allocation.

Development failures were real and corrected: an overbroad location-update test payload (19/20 initial focus pass), an invalid synthetic hash in the new upgrade fixture (359 passed/1 failed initial full run), and a server-controlled asynchronous checkbox (1/2 initial browser pass). Final full runs above passed after corrections; the availability control now uses a confirmed-state toggle. No prior branch's results are counted as this branch's execution.

Not executed: integrated replenishment, hosted deployment/database checks, physical scanner hardware, independent review, load tests or non-Chromium browsers. Assessment RV-02 status is unchanged despite existing browser regressions passing.

## INT-01 — Operational automation integration (Claude Code, 2026-12-16, actual local executions)

> Branch `feature/operational-automation`: `f4fbd7d` + `claude/replenishment` `d1144a0` + `codex/auto-assignment` `cbae9b2` + the INT-01 commits. **Not the submission.** Isolated environment: docker project `wms-operational-automation`, PostgreSQL 17 on 55561 (`wms`, `wms_test`, `wms_e2e`, `wms_demo` and the isolation databases), API 33840, demo 33841, browser server 33842. Fresh local credentials in an ignored `.env`. No hosted system accessed.

| Check | Result |
|---|---|
| Typecheck (`pnpm typecheck`, including `tests/e2e`) and lint (`pnpm lint`) after the merges | exit 0, without code changes beyond the conflict resolution |
| Unit (`pnpm test`) | contracts **61**, api **91**, web **185**: all passed |
| Integration, after the merges | 27 files, **395 passed**: 336 baseline + 34 replenishment + 25 automatic assignment |
| Integration, final | 28 files, **399 passed**, 0 failed (+4 in `operational-automation.int.test.ts`) |
| Mutation check | With the `REPLENISHMENT` provider registration removed, the new file fails **3 of 4**. Only the MANUAL-mode test passes, as it should. The registration was restored. |
| Browser (`pnpm test:e2e`, production build, fresh `wms_e2e`) | **80 passed** (2.7 min): 76 baseline + 2 replenishment + 2 automatic assignment |
| Production build (`pnpm build`) | exit 0. The existing Vite chunk-size warning is unchanged. |
| Provisioning simulation (`pnpm test:provisioning`) | **All 100 checks passed**, including `db:migrate` with the provisioned roles. Simulation only, not a hosted validation. |
| Clean install | `migrations.int.test.ts` (empty schema, all 10 migrations, rerun no-op, tables, grants, revert/reapply of each feature). `pnpm demo` reset applies 10. |
| Assessment walkthrough, default MANUAL/DIRECT | `pnpm demo` then `pnpm demo:walkthrough` on the integrated build: **Walkthrough passed** |
| Integrated demo | `pnpm demo` then `pnpm demo:automation`, then a scripted walkthrough through the HTTP API (handoff §6 steps 1–7, 20 checks). **20/20 ok.** The first two script runs failed on the script's own wrong expectations (J-050), not on the application. |
| Upgrade from the assessment schema | Steps below. |

**Upgrade steps**
1. `wms_demo` built by a temporary detached worktree at `f4fbd7d`: 8 migrations, `pnpm demo`, then its `pnpm demo:walkthrough` (passed).
2. The integrated `pnpm db:migrate` applied exactly `AutoAssignment1797811200001` and `Replenishment1797897600000`. A rerun applied none.
3. Row counts of 15 tables, total units (153) and MD5 checksums of balances, orders, tasks and audit events were **identical** before and after.
4. The upgraded defaults: MANUAL / DIRECT, members unavailable, no policies or forward-pick locations.
5. `demo --keep` changed nothing.
6. `pnpm demo:automation` and the 20-check walkthrough then passed **20/20** on the upgraded data. The pre-existing assessment balances, orders and tasks were still byte-identical.

Coverage of the owner's INT-01 acceptance list:

| Item | Where |
|---|---|
| Dedicated reserve and pick-face locations; min and max | acceptance "threshold and demand…"; demo fixture |
| Automatic assignment enabled; two eligible available workers | acceptance "threshold and demand…" (the work is split between both workers); demo |
| Low-stock threshold scenario; separate demand scenario | acceptance (RICE MIN_MAX 45; OIL DEMAND 25); demo (RPL-RICE, RPL-OIL) |
| Order waiting for replenishment | acceptance (hold reason asserted); demo RPL-O-3 |
| Automatically assigned replenishment work | acceptance (`task.auto-assign` with triggers `replenishment.plan` and `order.reserve`); demo |
| Worker execution through the scanner workflow | acceptance and demo (start + scanned confirmation by the assignee) |
| Automatic reservation after arrival | acceptance (`order.reserve-after-replenishment` by the worker); demo |
| Manual picking release; automatically assigned picking | acceptance (release with no assignee, PICK auto-assigned, trigger `order.release`); demo |
| Completion through the outbound workflow | acceptance and demo: pick, pack, stage and dispatch, each auto-assigned; order DISPATCHED |
| No eligible worker | acceptance "no eligible worker…"; demo step 6 |
| Manual and direct-picking mode | acceptance "manual assignment and direct picking are unchanged…"; assessment walkthrough; demo step 7; all regression suites |
| Provider refuses unusable replenishment | acceptance "expired reserve stock is not assigned" |

## INT-02 actual executions (Codex, 2026-12-16)

Starting integrated SHA `04096ea8da44045f7a10c528de84c425d2fdaf87`; own PostgreSQL 17.12 container/volume on 55571. R01: both unit/weight review regressions failed on the starting candidate; after correction, 20/20 focused integration (capacity, replenishment planning/outbound) and 2/2 configured-capacity unit tests passed. Broader integrated and compatibility validation follows below; earlier task results are not counted as INT-02 execution.

R02: before the fix, 4/5 targeted role tests failed; after the fix, all 21 focused tests passed (role changes plus existing replenishment configuration/execution). Explicit claim release permits reclassification; OPEN/IN_PROGRESS/EXCEPTION source claims block it, and historical inconsistent roles are refused by provider/start.

R03: initial draft probes used an invalid non-UUID key and tried to deactivate an in-use SKU; corrected to a UUID and an empty SKU fixture, retaining the existing SKU-in-use guard. Mutation check restored original unconditional validation temporarily: 2 desired deactivation cases failed / 2 controls passed. With the correction restored, 12/12 focused policy/configuration tests passed, including replay, stale versions, forbidden worker, invalid thresholds, enabling refusal and preserved outstanding claims.

### INT-02 R04 — truthful planning feedback

Web presentation target `pnpm --filter @wms/web test data.test.ts`: 10/10 passed across three matching files, including three new shortage/partial/created/idle cases. Browser target `pnpm test:e2e replenishment-feedback.spec.ts replenishment.spec.ts`: 3/3 passed. The first browser run passed the new shortage regression but failed the old test assertion for the intentionally removed “created, unassigned” wording; that assertion was updated, then the whole target passed. No false coverage or assignment claim remains in the command notice.

### INT-02 — assignment timestamp precision

New integration test places two receipts 800 microseconds apart with inverse UUID order. Original integrated code reversed them (1/1 failed). Preserving SQL ordering passes `pnpm test:integration operational-task-order.int.test.ts auto-assignment.int.test.ts`: 25/25. Existing equal-time tie and worker workload coverage retained.

### INT-02 — final integrated validation (2026-12-16)

Final application code `f2d5ff8042d9adcaf881f7ec0a319962ea955168`, correction branch `codex/operational-automation-final`, exact start `04096ea8da44045f7a10c528de84c425d2fdaf87`. **342 unit, 411 PostgreSQL integration (32 files), 81 production-build browser and 100 provisioning simulation checks passed.** Lint/typecheck/build and production-image TLS/seed/migration/smoke/walkthrough/SIGTERM rehearsal passed. No skipped final suite checks; existing large-bundle warning remains.

External demo: 23/23 checks on the upgraded assessment fixture; 25/25 on clean ten-migration installation including manager/3D pages and mobile replenishment execution. Full assessment walkthroughs passed using baseline on upgraded schema and corrected app on clean schema. Migration preserved all original columns/rows of 23 populated tables, applied exactly two ordered migrations, kept MANUAL/DIRECT defaults, then reran as a no-op. Actual old contracts reject new REPLENISHMENT data; schema down failed atomically with 23514 and preserved all rows/history. These are local results, not hosted compatibility.

[Detailed acceptance, focused red/green corrections, genuine review disposition and executed logs](reviews/INT02_ACCEPTANCE_CODEX.md). [Release/rollback checklist](INT02_RELEASE_CHECKLIST.md). CI publication is recorded separately in the delivery report. No re-investigation of RV-02 or unrelated frozen limitations.
### DATA-01 — Rich demonstration data (2026-12-16)

Claude Code, `claude/rich-demo-data` from `f4fbd7d`. Author validation only, not an independent review. Isolated Docker project `wms-rich-demo-data` (PostgreSQL 55581), demo app 33851, browser tests 33852; fresh local credentials, never committed. Details and the walkthrough: [RICH_DEMO_DATA_HANDOFF](RICH_DEMO_DATA_HANDOFF.md).

| Check | Result |
|---|---|
| `pnpm lint` | Pass (the first run found 2 errors in the new files, a type-only import and an `.mjs` outside the TypeScript project; both fixed, rerun passed) |
| `pnpm typecheck`, `pnpm build` | Pass |
| `pnpm test` | 340 passed: 61 contracts, 96 API (10 new in `rich-demo.test.ts`: counts, unique codes, EAN-13 check digits, API payload validity, capability compatibility, single-SKU homes, capacity and weight fit, ≥150 lots, demand within stock, held orders exceed stock, determinism, history ≤1,000 rows with seasonality, key format, loopback guard), 183 web |
| `pnpm test:integration` | 336 passed (22 files) |
| `pnpm test:e2e` | 76 passed (2.7 min), production build, Chromium |
| First populate (clean demo DB) | 0 failed; 4,981 commands applied; only the 8 intended shortage orders answered HELD |
| Repeat run | 0 applied, 952 replayed, 0 failed; counts of operations, movements, stock, tasks, orders and audit events identical |
| Interrupted run, then resume | Stopped after ~70 s (around SO-00041); the resumed run finished with 0 failed; a third run applied 0 |
| DEMO preservation | Checksums of every row of the 19 DEMO-warehouse tables, the DEMO warehouse and its 2 users identical before and after populate (both validation builds); `pnpm demo:walkthrough` passes afterwards |
| Counts (SQL) | 22 users (2/20), 11 zones, 116 locations (2 blocked), 74 SKUs, 157 lots, 35 inbound, 260 outbound (140 dispatched, 46 released, 32 reserved, 36 open incl. 8 held, 5 cancelled, 1 cancelling), 1,667 tasks, 7 exceptions, 961 synthetic rows |
| Consistency (SQL) | 0 of 1,317 balances differ from their ledger movements; 10,497 in − 736 out = 9,761 on hand; 0 negative balances; 0 balances reserved beyond quantity; 0 locations over unit capacity; 0 storage locations with two SKUs |
| Screens | 15 screenshots in [evidence/rich-demo-data](evidence/rich-demo-data/): control tower, 2D and 3D floor plan, locations, SKUs, inventory, inbound, orders, tasks, exceptions, planning (real and synthetic history, demand table), adjustments, worker queue |
| Labels | `pnpm demo:populate:labels`: 293 labels written |

**Not done:** an independent review; any hosted run (not authorized); manual camera scanning of the new labels on a phone.

Extended-demo initial validation (2026-12-16): typecheck, build, lint passed; 22/22 focused integration (migration registration/defaults, combined workflow, four corrections and ordering), 11/11 rich-seed unit including explicit target/TLS confirmation passed. Full local population/preservation and wider regressions follow publication; not claimed complete.

### WF-03 — Skill-aware workforce allocation (Claude Code, 2026-12-16, actual local executions)

`claude/worker-skills` from `d04c3c9`. Author validation only, not an independent review. Isolated Docker project `wms-worker-skills` (PostgreSQL 55591), demo app 33861, browser tests 33862, fresh local credentials; Node 24.24.0, pnpm 10.34.10. No hosted system accessed.

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass |
| `pnpm test` | 359 passed: 61 contracts, 110 API (6 new in `worker-skills.test.ts`), 188 web |
| `pnpm test:integration` (full) | 419 of 420 passed (33 files). The one failure was the new no-eligible test, edited during the run (new message text). Rerun on the final code: `worker-skills`, `auto-assignment`, `operational-automation`, `operational-task-order` and `migrations`, **44 of 44 passed** |
| New integration cases (`worker-skills.int.test.ts`, 9) | Backward compatibility; qualified versus unqualified ranking with audited reasons; zone restriction; movement across two zones; explicit forklift requirement, unrestricted profiles included; no eligible worker; manual and creation-time restrictions with rollback; start refused after a profile change; validation, versioning, audit and authorization |
| Browser (`pnpm test:e2e`, chosen specs) | `worker-skills.spec.ts` (new: skill checkboxes, zone multi-select, equipment, zone requirement) and `auto-assignment.spec.ts` (existing, 2): **3 of 3 passed**. The full browser suite was not run |
| Clean install (E2E database) | 11 migrations applied, `WorkerSkills1797984000000` last |
| Upgrade of a populated FC01 | Baseline `d04c3c9` populate (0 failed, 4,978 applied). Then `db:migrate` applied only `WorkerSkills1797984000000`. Row checksums of FC01's tasks (1,669), balances (1,317), movements (1,684), orders, inbound, exceptions, locations and DEMO's tasks were identical before and after the migration and after the workforce seed. Operations grew only by the 21 configuration commands |
| `pnpm demo:workforce` on that FC01 | 1st run: 21 applied (20 workers + HVY). 2nd run: 0 applied, 21 already configured. SQL: 0 active assigned tasks whose assignee fails skill, zone or equipment. The first run also printed a warning for 2 HVY picks, from applying the zone before the members; the order was corrected to members first |
| API smoke on FC01 | 20 queued tasks show per-member reasons. Assigning a pick to packer fc.worker17 is refused: `409 NOT_QUALIFIED`, "Lacks the Picking skill required for PICK tasks. Not permitted in zone GEN." |
| Fresh `pnpm demo` + `pnpm demo:populate`, 1st profile plan | 0 failed for the fixture, but the workforce step failed: 2 assigned picks (fc.worker13 and fc.worker16, from CLD) lay outside those pickers' zones on this build. The step reported it and exited non-zero. **Cause:** the fixture rotates mixed-category orders across pickers, so the pick zone follows the allocation. **Fix:** order pickers may work in every storage zone and hold forklift authorization |
| Fresh `pnpm demo` + `pnpm demo:populate`, final plan | 0 failed. Fixture plus workforce: 4,991 commands applied; workforce 21 applied, no warning. SQL: 0 of 35 active assigned FC01 tasks have an unqualified assignee; 20 restricted members, 9 forklift-authorized |
| Repeat `pnpm demo:populate`, then `pnpm demo:workforce` | Populate: 0 applied, 949 replayed; workforce 21 already configured. Standalone: 0 applied |

The upgrade row above used the first profile plan; the final plan only widens the pickers and adds HVY to worker10's zones. Unit and lint checks were rerun after the change: 6 of 6, lint clean, API typecheck clean.
