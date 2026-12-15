# FOUNDATION-001 independent review disposition (FIX-001)

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

**Original candidate:** `522dbca7616464117efdbe724e8d7797af0e0929` (branch `claude/foundation-001`, PR #1, base `40538b3`). **Independent verdict: FAIL.** Codex reviewed it on 2026-12-14 and reproduced all 93 original tests, but three adversarial tests failed (F-01 to F-03) and the hosted provisioning recipe was defective (F-04).

Records:
- The report is preserved unchanged in [reviews/FOUNDATION_001_REVIEW_CODEX.md](reviews/FOUNDATION_001_REVIEW_CODEX.md).
- Its evidence is in [reviews/FOUNDATION_001_REVIEW_CODEX_EVIDENCE.md](reviews/FOUNDATION_001_REVIEW_CODEX_EVIDENCE.md).
- The remediation task is in [handoffs/FOUNDATION_001_FIX_001_PROMPT.md](handoffs/FOUNDATION_001_FIX_001_PROMPT.md).

The FAIL verdict stands for `522dbca`. Claude Code wrote the remediation below as the implementer, on the same branch. The owner authorised committing and pushing it on 2026-12-14, without a merge. The dispositions are the implementer's own; under AGENTS §9 they are not approved until an independent reviewer re-validates them.

| Finding | Severity | Disposition | Change | Regression evidence |
|---|---|---|---|---|
| F-01: obsolete credentials could issue a usable session after a password reset | High | Fixed; awaiting re-validation | Login re-reads and locks the user row (`FOR SHARE`) inside its issuance transaction and requires the same active user and verified hash. One lock protocol is shared with reset ([D-031](DECISIONS.md), accepted) | IT-F09 tests 1–2 and 6 |
| F-02: failed browser-session replacement left committed session state | Medium | Fixed; awaiting re-validation | Revoking the previous session, inserting the new one and building the response body share one transaction. The cookie is set only after commit | IT-F09 tests 3–4 |
| F-03: concurrent seed reset violated `user_sessions_revoked_ck` | Medium | Fixed; awaiting re-validation | Every `revoked_at` is set to `statement_timestamp()`. Reset locks all user rows, then revokes in one statement. The constraint is unchanged | IT-F09 test 5 |
| F-04: hosted provisioning relied on superuser-only `ALTER ROLE` attributes | Medium | Fixed for a **simulated** non-superuser administrator. **Hosted Supabase not verified** | New `provision-managed.sql` and read-only `verify-provisioning.sql`. `provision.sql` stays superuser-only. README corrected ([D-032](DECISIONS.md), provisionally accepted pending hosted validation) | `pnpm test:provisioning`: 100 checks |

## Rationale

### F-01 and F-03: one lock protocol (D-031, accepted)
- **Root cause of F-01.** The session INSERT's foreign-key check takes `FOR KEY SHARE` on the user row. That lock does not conflict with a password reset's `UPDATE`, so a login verified before the reset could commit a session after it.
- **Fix.**
  - Argon2 verification still runs before any transaction, so no lock is held while hashing.
  - The short issuance transaction then takes `SELECT … FOR SHARE` on the user row. That lock conflicts with every `UPDATE` of the row (reset, deactivation) but not with other logins of the same user.
  - Under READ COMMITTED, the locking read returns the newest committed row. A reset that committed first is therefore detected: the stored hash no longer equals the verified one, so the login returns a generic 401 and creates no session. A reset that starts later waits for the login to commit, and its revocation then includes the new session.
- **Credential version.** The password hash serves as the credential version. Every reset writes a freshly salted Argon2 hash, so the schema does not change.
- **Root cause of F-03.** Revocation used `now()`, which is the transaction start time. A session issued while the reset waited for a lock therefore had `created_at` later than `revoked_at`. `statement_timestamp()` is evaluated when the revoking statement runs, so the `revoked_at >= created_at` constraint is kept and satisfied.
- **Lock order.**
  - The order is warehouse row → user rows (ascending username) → session rows. It is consistent with ARCHITECTURE's "warehouse `FOR UPDATE` first" rule. Login is not a warehouse command, so it takes only user → session.
  - Login can revoke a session that belongs to another user, namely the previous holder of the browser. The old seed revoked sessions one user at a time, so it could hold a session row while waiting for a user row that a login held. The seed now locks all user rows before any session row.
  - A mutation check shows the risk is real. With the old seed order and the new login, the lock-order test fails with `40P01 deadlock detected`. With the new order, it passes.

### F-02: atomic replacement
`login(credentials, replacedToken)` performs four steps in one transaction:
1. Revoke the browser's previous session.
2. Insert the new session.
3. Read the memberships for the response body.
4. Return the token, which the route sets as a cookie only after the transaction has committed.

A failure in any step rolls all of them back. The original session stays valid, no orphan session is left and no cookie is sent. These behaviours are unchanged: the response body, the cookie attributes, the generic 401 and the revocation of the browser's previous session.

### F-04: managed recipe and verifier (D-032, provisionally accepted)
- **Why the old recipe fails.** A non-superuser `CREATEROLE` administrator cannot change `SUPERUSER`, `CREATEDB`, `REPLICATION` or `BYPASSRLS`, not even to set the `NO…` form. It can, however, create roles with those restrictive attributes.
- **`provision-managed.sql`.**
  - Creates missing roles with `CREATE ROLE … LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`.
  - On existing roles, only sets `LOGIN` and the password.
  - Grants `CONNECT` and `CREATE` on the current database to `wms_migrator` and `CONNECT` to `wms_runtime`.
  - Does not create a database, and does not revoke `PUBLIC` privileges on the provider's shared database.
- **`verify-provisioning.sql`.** It verifies the rules instead of assuming the provider's ACL model matches the local one. It fails on any of these:
  - elevated attributes on a WMS role;
  - any role membership of a WMS role, or a non-admin member of one;
  - runtime `CREATE` on the database or on any schema;
  - default privileges for anyone else on objects that `wms_migrator` creates or that live in `wms`;
  - wrong ownership in `wms`;
  - any `wms` schema, table, column or function grant beyond runtime's `SELECT/INSERT/UPDATE` (`SELECT/INSERT` on history);
  - a missing or disabled append-only trigger.

  `PUBLIC` database privileges and other tables that runtime can reach are provider-owned, so they appear as advisories rather than failures.

## Results before and after (actual runs on 2026-12-14)

| Check | Original `522dbca` | FIX-001 tree (tested before commit) |
|---|---|---|
| Codex adversarial suite (temporary copy, removed after each run) | 4 passed, 3 failed: stale login 200 with `/me` 200; replacement 500 with 2 live sessions; reset 23514 `user_sessions_revoked_ck` | 7 passed, 0 failed |
| IT-F09 `session-concurrency.int.test.ts` | Source files reverted to `522dbca`: 1 passed, 5 failed. Tests 1–5 failed (401 expected, got 200; login not blocked behind the reset; 2 sessions; cookie set on a 500; 23514). Only the lock-order test passed: the original login took no user lock, so no deadlock cycle existed | 6 passed, 0 failed |
| Lock-order mutation (fixed login + original seed order) | n/a | Lock-order test fails with `40P01 deadlock detected`, as intended |
| Unit / integration / E2E | 33 / 56 / 4 passed (Codex and FOUNDATION-001 runs) | 33 / 62 / 4 passed (the 62 are the 56 original tests plus 6 new) |
| Old `provision.sql` as a non-superuser `CREATEROLE` administrator | 42501 (Codex) | Still 42501, by design: superuser-only, reproduced in the simulation |
| Managed recipe in the simulation | n/a | `pnpm test:provisioning`: 100 of 100 checks |

The detailed rows are in [TEST_PLAN](TEST_PLAN.md) §8.

## Remaining limitations
- **F-04 is validated only by simulation.** The simulation runs stock PostgreSQL 17.12 in two administrator profiles plus the superuser recipe. It does not model:
  - Supabase's actual roles, default privileges, extensions or pooler;
  - whether the project administrator owns the database or holds `GRANT OPTION` on it;
  - the provider's statement logging. Role passwords are sent as SQL literals, as in `provision.sql`, so they could appear in the provider's logs.

  The hosted smoke test must run the recipe and the verifier against the real project.
- **No lock timeout on login.** If a user row stays locked, login waits for it. The ARCHITECTURE lock-timeout and deadlock → 503 policy belongs to the FOUNDATION-002 command kernel and has not been applied to auth.
- **CI.** GitHub Actions passed on `522dbca` (push and pull_request runs). The FIX-001 tree, including the new `pnpm test:provisioning` CI step, has not run in CI.
- **Decisions (owner, 2026-12-14).** D-031 is accepted. D-032 is provisionally accepted pending actual hosted validation. D-029 and D-030 remain provisional until updated CI and independent validation pass.
- **Owner disposition of these limitations (2026-12-14):** they are accepted as documented and need no further implementation in FOUNDATION-001.
