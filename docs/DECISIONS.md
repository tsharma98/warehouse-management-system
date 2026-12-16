# Decision Log

Append-only. IDs `D-###` are unique and never reused. Do not edit an Accepted decision; add a new one that supersedes it.

**Status:** `Proposed` · `Provisionally accepted` (owner-accepted, pending independent validation) · `Accepted` (binding) · `Superseded by D-###` · `Rejected`.
Agents may propose; the project owner accepts.

## Template
```
### D-### — Title
- Status:
- Date:
- Context:
- Decision:
- Rationale:
- Consequences:
```

---

### D-001 — Git repository is the shared source of truth
- **Status:** Accepted
- **Date:** 2026-12-12
- **Context:** Multiple AI tools (ChatGPT, Claude Code, Codex) work on this project and do not share conversation histories.
- **Decision:** The GitHub repository and its documentation are the authoritative shared project knowledge. Docs outrank chat context.
- **Rationale:** Lets any independent agent understand and continue the project, and keeps the work auditable.
- **Consequences:** Findings, requirements and decisions must be written into the repo to count. Agents update docs with their work (AGENTS.md §7).

### D-002 — AI collaboration strategy and roles
- **Status:** Accepted
- **Date:** 2026-12-12
- **Context:** The assessment evaluates efficient use of AI across learning, discovery, design, implementation and validation.
- **Decision:**
  - ChatGPT: domain learning, research, product discovery, requirements, architecture, planning.
  - Claude Code: primary implementation agent.
  - Codex: independent review, testing, parallel implementation.
- **Rationale:** Separates research/planning from implementation and gives implementation an independent reviewer.
- **Consequences:** Reviews are done by an agent other than the author; parallel work uses separate Git worktrees (AGENTS.md §9–10). Role boundaries may be revisited via a new decision.

### D-003 — Warehouse configuration
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-01 in consolidated handoff.
- **Decision:** Single manual warehouse/owner; zone/location hierarchy, integer units, optional batch/expiry, homogeneous SKU storage, compatibility tags and blocked status.
- **Rationale:** Manageable configuration and traceability without physical/compliance modelling.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

### D-004 — Inbound and putaway
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-02 in consolidated handoff.
- **Decision:** Local expectations, partial receipt, explicit discrepancy/short close, QC pass/hold/reject, directed putaway with pending capacity reservation.
- **Rationale:** Complete inbound and physical accountability without ERP/dock integration.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

### D-005 — Inventory and reservations
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-03 in consolidated handoff.
- **Decision:** Full-order atomic reservation at location/batch level; existing eligible stock only; FEFO/FIFO, expiry <= local date ineligible; explicit loss deficits.
- **Rationale:** Deterministic allocation and truthful inventory.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

### D-006 — Outbound custody
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-04 in consolidated handoff.
- **Decision:** Discrete direct picking, partial pick but hold-only incomplete dispatch, one package/shipment, physical handover deduction.
- **Rationale:** Complete outbound without replenishment or split-shipment complexity.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

### D-007 — Exceptions and recovery
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-05 in consolidated handoff.
- **Decision:** Authorized auditable adjustment, discrepancy/reallocation, verified recovery after cancellation, safe logical retries.
- **Rationale:** Preserve custody and concurrency guarantees without dedicated counting.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

### D-008 — Role-specific interfaces
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-06 in consolidated handoff.
- **Decision:** Manager desktop, worker mobile, backend roles/assignments, keyboard-compatible scans and manual fallback.
- **Rationale:** Distinct operational experiences without hardware dependency.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

### D-009 — Forecasting and workforce
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-07 in consolidated handoff.
- **Decision:** Moving average plus configurable uplift; workload-based labour estimation and manual assignment.
- **Rationale:** Meaningful transparent planning without ML or scheduling optimization.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

### D-010 — Financial visibility and intelligence
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-08 in consolidated handoff.
- **Decision:** C-F21 and C-F22: financial estimates and unified rule-based intelligence P0.
- **Rationale:** Make operational decisions and costs visible without accounting or autonomous AI.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

### D-011 — Weight and spatial metadata
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-09 in consolidated handoff.
- **Decision:** C-F23 and C-F24: configured weight constraints and spatial metadata P0.
- **Rationale:** Address heavyweight and prepare visualization without certified engineering or rendering scope.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

### D-012 — Optional differentiators and benchmarking
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Milestone 03 owner approval; discussion alias D-10 in consolidated handoff.
- **Decision:** C-F25 high-priority P1; C-F26 and C-F27 P1; DOC-01 parallel research.
- **Rationale:** Differentiation only after validated core; no real equipment integration or unsupported industry claims.
- **Consequences:** See approved REQUIREMENTS.md for detailed scope and acceptance contracts. P1 remains conditional; unresolved policies and technical mechanisms are not accepted by this entry.

The amendments D-010–D-012 supersede conflicting earlier scope exclusions only. Original owner-approved product groups map to D-003–D-009. No architecture decisions are accepted here.


### D-013 — Technology stack
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Express, strict TypeScript, Node LTS, TypeORM + pg, PostgreSQL, explicit migrations.
- **Rationale:** Owner familiarity and SQL correctness.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-014 — Modular monolith
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** One synchronous backend and database; inventory owns mutations.
- **Rationale:** Atomic cross-module workflows.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-015 — Workspace and UI
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** pnpm, shared Zod, React/Vite, Tailwind/shadcn, Router, TanStack Query, role-specific responsive SPA.
- **Rationale:** Fast delivery and shared contracts.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-016 — Warehouse serialization
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Warehouse row lock for all critical writes, short transactions.
- **Rationale:** Correctness over throughput; P1 performance.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-017 — REST and authentication
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Versioned REST, database sessions, Argon2id, role and assignment enforcement.
- **Rationale:** Simple revocable access.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-018 — Test and hosting
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Vitest/Supertest/real PostgreSQL/Playwright, Docker Compose, GitHub Actions, Railway and Supabase.
- **Rationale:** Reproducible local fallback and public demo.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-019 — Inventory identity and ledger
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Immutable receipt layers, commitment-associated balances, restricted unidentified custody, atomic append-only ledger.
- **Rationale:** Preserve FIFO and physical accountability.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-020 — Commitment accounting
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Q=S+F+D+H+R, exact F custody, replacement lineage and order-line bound.
- **Rationale:** No duplicate demand or concealed deficits.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-021 — Derived movement claims
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Task remaining quantity protects source and destination; reconcile unsupported claims and real violations.
- **Rationale:** Eliminate duplicated lifecycles.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-022 — Operational states
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Coarse order lifecycle, derived holds/progress, mandatory start, explicit recovery/repack and actual-departure reconciliation.
- **Rationale:** Preserve physical reality without duplicated status.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-023 — Transactions
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** READ COMMITTED with warehouse lock first, scoped manager, stale versions, atomic audit/result.
- **Rationale:** Protect invariants and race outcomes.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-024 — Idempotency and uncertainty
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Canonical command/target/payload hash, historical replay, persistent client operation identity, verified reconciliation.
- **Rationale:** Safe retry without physical repetition.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-025 — Security and audit
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Private wms schema, runtime grants, append-only history, current membership and assignment checks.
- **Rationale:** No browser bypass or silent history edits.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-026 — API and schema
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Explicit commands, scan codes, shared Zod DTOs, relational constraints, exact numeric transport.
- **Rationale:** Stable shared contracts and clear errors.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.


### D-027 — Planning and extension boundaries
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approval in Milestone 04.1 (D-013–018) or 04.5 (D-019–027, groups A–G).
- **Decision:** Read-only forecast/finance/intelligence, covered history, multi-day workforce, spatial metadata, optional extensions through existing contracts.
- **Rationale:** Transparent estimates and minimal infrastructure.
- **Consequences:** See ARCHITECTURE.md for binding detailed contracts; implementation and verification pending.

### D-028 — Business policy approval and review clarifications
- **Status:** Accepted
- **Date:** 2026-12-13
- **Context:** Owner approved BP-01–32 in 04.3 and all review groups A–G in 04.5, without changes.
- **Decision:** Adopt REQUIREMENTS.md §8 policy amendments and ARCHITECTURE.md detailed contracts; later clarifications govern earlier ambiguous wording.
- **Rationale:** Close implementation-critical gaps found by Claude and Codex without changing P0 priorities.
- **Consequences:** No new P1 obligations; unapproved edge policies remain gated. See review disposition.

### D-029 — FOUNDATION-001 toolchain and dependency pins
- **Status:** Accepted (owner, 2026-12-14). Provisionally accepted on 2026-12-13. Proposed by Claude Code in FOUNDATION-001.
- **Date:** 2026-12-13
- **Context:** Architecture requires verified, pinned LTS tooling (R-19). Registry checks on 2026-12-13 found newer majors than the architecture anticipated.
- **Decision:** Node 24.24.0 (`.nvmrc`, `engines` `>=24.11 <25`, `engine-strict`); pnpm 10.34.10 via `packageManager`; TypeScript 6.0.3; Express 5.3.0; TypeORM 1.1.4 with pg 8.23.1; Zod 4.6.7; React 19.3.1, React Router 8.5.4, TanStack Query 5.108.7, Vite 8.4.2, Tailwind 4.3.5 with shadcn/ui-style components kept in-repo; Vitest 5.1.2, Supertest 7.3.2, Playwright 1.66.0; ESLint 10 + typescript-eslint 8.75; PostgreSQL `17.12-alpine` locally and in CI. Exact versions in a frozen lockfile. Added small libraries: `@node-rs/argon2` (Argon2id, prebuilt binaries, no install scripts), `cookie-parser`, `express-rate-limit`, `helmet` (security headers), `tsx` (dev runner). No dependency lifecycle scripts run (`ignoredBuiltDependencies: esbuild`). GitHub Actions pinned by commit SHA.
- **Rationale:** Node 26 is also LTS, but the accepted target is 24 (supported to 2028). pnpm 12 is a new natively distributed CLI and pnpm 11 a recent major; 10.x is actively patched and widely supported by CI/hosting tooling. TypeScript 7 is excluded because typescript-eslint 8.75 supports `<6.1`. TypeORM 1.x is the maintained line (0.3 superseded). Supabase documentation indicates PostgreSQL 17 as the hosted default; the exact project version is unverified until the hosted smoke test.
- **Consequences:** Upgrades are explicit lockfile changes. Re-check the PG major and Railway Node support during the hosted smoke test.
- **Status note (2026-12-14):** Codex independently reviewed candidate `522dbca` ([report](reviews/FOUNDATION_001_REVIEW_CODEX.md)), with verdict **FAIL** on F-01 to F-04. None of the four findings concerns the toolchain. Codex found this pinned set locally validated but kept it provisional until CI and the hosted smoke test. GitHub Actions has since passed on `522dbca`. FIX-001 changes no dependency. **Still provisionally accepted** (owner, 2026-12-14) until updated CI and independent validation pass.
- **Acceptance note (2026-12-14):** The owner accepted this decision in the FOUNDATION-002 handoff ([prompt](handoffs/FOUNDATION_002_PROMPT.md)). As the owner reported, both updated CI runs passed, and Codex's targeted revalidation of `080275d` passed (33 unit, 69 integration and adversarial, 4 E2E tests, 100 provisioning checks). PR #1 was merged as `c83dbcf`. The hosted re-checks listed under Consequences are still outstanding.

### D-030 — FOUNDATION-001 implementation conventions
- **Status:** Accepted (owner, 2026-12-14). Provisionally accepted on 2026-12-13. Proposed by Claude Code in FOUNDATION-001.
- **Date:** 2026-12-13
- **Context:** ARCHITECTURE §1–4 and D-017/D-025 leave mechanism details to implementation; these choices refine, and do not change, the accepted contracts.
- **Decision:**
  - Roles: fixed names `wms_migrator` (owns database objects, runs migrations) and `wms_runtime` (API and seed). Runtime gets SELECT/INSERT/UPDATE on identity tables, SELECT/INSERT only on `operations`/`audit_events`, and no DELETE, TRUNCATE or DDL anywhere. Row triggers reject UPDATE/DELETE on history for every role. Migrations revoke `anon`/`authenticated`/`service_role` access to `wms` where those roles exist. TypeORM's migrations table lives in `wms`.
  - Schema refinements: `warehouses` starts minimal (id, code, name, timezone, currency INR); planning/finance columns arrive with their slices through new migrations. Added `warehouses.name` and `users.display_name` for UI labels. Usernames are lower-case; `password_hash` must be `$argon2id$`.
  - Sessions: 32-byte random token in cookie `wms_session`, SHA-256 hex at rest; absolute expiry from the database clock (default 12 h, `SESSION_TTL_HOURS`); revoked on logout, on a new login from the same browser and when the seed resets a user. User and membership state are re-read on every request.
  - CSRF: every POST/PUT/PATCH/DELETE under `/api` must carry an `Origin` exactly matching `APP_ORIGINS`; a missing or `null` Origin is rejected, so non-browser clients send the app origin explicitly. No CORS headers.
  - Rate limit: failed logins per client IP (default 10 per 15 min), in-memory store, valid for the single deployed instance. `TRUST_PROXY` accepts only a hop count or explicit addresses; `true` is refused.
  - TLS: `DATABASE_SSL=disable|verify-full` (explicit in production); `sslmode` in URLs is rejected so certificate verification cannot be silently weakened.
  - Role-protected endpoint: `GET /api/v1/warehouses/:id` is manager-only (warehouse settings are manager information per the role matrix).
  - Entities use TypeORM `EntitySchema` (no decorators/reflect metadata) and explicit SQL where database time or joins are clearer.
- **Rationale:** Least privilege and fail-closed defaults with the smallest mechanism that satisfies D-017/D-025 and the FOUNDATION-001 acceptance tests.
- **Consequences:** Hosted provisioning must create the same role names (no `CREATE DATABASE` on Supabase; see README). A multi-instance deployment would need a shared rate-limit store.
- **Status note (2026-12-14):** Codex's review of `522dbca` returned **FAIL** and said not to promote this decision. The findings were: F-01 (High), an obsolete-credential session race; F-02, non-atomic session replacement; F-03, a reset timestamp violation; F-04, a superuser-only hosted provisioning recipe. FIX-001 keeps the contracts above and refines their mechanisms in D-031 (accepted) and D-032 (provisionally accepted). Dispositions: [FOUNDATION_001_REVIEW_DISPOSITION.md](FOUNDATION_001_REVIEW_DISPOSITION.md). **Still provisionally accepted** (owner, 2026-12-14) until updated CI and independent validation pass.
- **Acceptance note (2026-12-14):** Accepted by the owner on the same evidence as D-029. Hosted provisioning stays under D-032.

### D-031 — Session issuance lock protocol and revocation time
- **Status:** Accepted (owner, 2026-12-14). Proposed by Claude Code in FOUNDATION-001-FIX-001.
- **Date:** 2026-12-14
- **Context:** Codex's FAIL review of `522dbca` found three session defects:
  - **F-01:** a login verified just before a password reset could still issue a usable session. The session INSERT's foreign-key check locks the user row only `FOR KEY SHARE`, which does not conflict with the reset's UPDATE.
  - **F-02:** session replacement ran as separate autocommit statements.
  - **F-03:** reset revocation used the transaction-start `now()`, so `user_sessions_revoked_ck` rejected sessions created while the reset waited.
- **Decision:**
  - **Login.** Argon2 verification runs outside any transaction. Then one short READ COMMITTED transaction:
    1. Locks the user row `FOR SHARE`.
    2. Requires the user to be active and `password_hash` to equal the verified hash.
    3. Revokes the session this browser already held.
    4. Inserts the new session.
    5. Builds the response body.

    The cookie is set only after commit. Any failure rolls back all of these steps.
  - **Lock order:** warehouse row → user rows (ascending username) → session rows. A transaction that changes several users' credentials, as the seed reset does, locks all their user rows before touching any session row. No lock is held during Argon2.
  - **Revocation time:** every `revoked_at` (logout, replacement, reset) uses `statement_timestamp()`. The `revoked_at >= created_at` constraint stays.
- **Rationale:**
  - `FOR SHARE` conflicts with every UPDATE of the user row (reset, deactivation) but not with concurrent logins of the same user.
  - The locking read returns the newest committed row. A reset that committed first is therefore rejected, and a reset that starts later waits and then revokes the new session.
  - The password hash serves as the credential version, because every reset writes a freshly salted hash, so no schema change is needed.
  - A mutation check confirmed the ordered locking is needed: with the old per-user seed order, the new login lock deadlocks (`40P01`).
- **Consequences:**
  - The API, cookie, response and schema do not change.
  - Login can briefly wait behind a reset.
  - Future code that changes credentials, active state or sessions must follow this order.
  - Login sets no lock timeout yet. The command kernel's lock-timeout and deadlock → 503 policy (ARCHITECTURE, FOUNDATION-002) is not applied to auth.

### D-032 — Managed-host database provisioning recipe
- **Status:** Provisionally accepted (owner, 2026-12-14), pending actual hosted validation. Proposed by Claude Code in FOUNDATION-001-FIX-001. Validated by simulation only so far.
- **Date:** 2026-12-14
- **Context:** F-04. The README told Supabase operators to follow `provision.sql` without `CREATE DATABASE`. Its `ALTER ROLE … NOSUPERUSER … NOBYPASSRLS` fails with 42501 for a non-superuser administrator, and Supabase documents that its `postgres` role is not a superuser.
- **Decision:**
  - `infra/db/provision.sql` stays the superuser recipe for Docker and CI.
  - `infra/db/provision-managed.sql` runs inside an existing managed database as a non-superuser `CREATEROLE` administrator. It:
    - creates missing roles with `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS` and a password;
    - only sets `LOGIN` and the password on existing roles;
    - grants `CONNECT` and `CREATE` on the current database to `wms_migrator`, and `CONNECT` to `wms_runtime`;
    - creates no database and revokes no `PUBLIC` privilege on the provider's shared database.
  - `infra/db/verify-provisioning.sql` is read-only. It runs at the end of the managed recipe and again after migrations. It fails when any of these holds:
    - a WMS role has an elevated attribute;
    - a WMS role is a member of any role, or a non-admin role is a member of a WMS role;
    - `wms_runtime` has `CREATE` on the database or on any schema;
    - default privileges exist on objects that `wms_migrator` creates or that live in `wms`;
    - ownership in `wms` is wrong;
    - any `wms` grant exceeds runtime's `SELECT/INSERT/UPDATE`, or `SELECT/INSERT` on history tables;
    - an append-only trigger is missing or disabled.

    It reports `PUBLIC` database privileges and other tables that runtime can reach as advisories, not failures.
  - `infra/db/managed-sim.sh` (`pnpm test:provisioning`, added to CI) runs the simulation in disposable containers.
- **Rationale:** A `CREATEROLE` administrator can set restrictive attributes at creation but cannot alter them. Checking every rule explicitly replaces the assumption that the provider's ACL model matches the local one, and no rule is weakened to let provisioning succeed.
- **Consequences:**
  - Hosted order: managed recipe → `db:migrate` → verifier.
  - A pre-existing role with excess attributes or memberships fails verification. The owner or provider must fix it.
  - Passwords are sent as SQL literals, as in `provision.sql`. Check the provider's statement logging first, or reset them afterwards with psql `\password`.
  - Compatibility with hosted Supabase is unverified until the hosted smoke test.
- **Status note (2026-12-14):** Still provisionally accepted (owner, FOUNDATION-002 handoff). Actual hosted validation is outstanding; it does not block local development.
- **Status note (2026-12-15):** The owner keeps this decision provisional until hosted validation.

### D-033 — Command kernel implementation conventions
- **Status:** Accepted (owner, 2026-12-14), subject to consistency with the approved historical replay and authorization contracts (ARCHITECTURE §4, D-024, D-025). Where this entry and those contracts differ, the contracts govern. Proposed by Claude Code in FOUNDATION-002. Independent review is pending.
- **Date:** 2026-12-14
- **Context:** D-023–D-026 and ARCHITECTURE §4–5 fix the transaction, idempotency, audit and error contracts. These choices implement them and do not change them. They bind every later command slice.
- **Decision:**
  - **Kernel.** `createCommandRunner({ dataSource, clock, lockTimeoutMs })` in `apps/api/src/modules/operations/run-command.ts`. A command is `{ name, roles, reason?, execute(ctx, payload) }`. `execute` gets a context with:
    - the transaction's `EntityManager`;
    - the locked warehouse;
    - the actor and their current role;
    - the target and the future operation id;
    - `now` and `businessDate`;
    - `audit()`.

    Handlers use only `ctx.manager`, never a global repository or the DataSource.
  - **Order inside one READ COMMITTED transaction:**
    1. `set_config('lock_timeout', '5000ms', true)`.
    2. Lock the warehouse `FOR UPDATE`: 404 if it is missing.
    3. Lock the user `FOR SHARE`. This continues D-031's order: warehouse → users → sessions.
    4. In a separate statement, check that the session is live and that the active membership exists: 401 or 403 otherwise.
    5. Look up `(warehouse, actor, key)`.
    6. Role check, then read the clock once.
    7. Run the handler.
    8. Insert the operation last.
  - **Idempotency.** The key is scoped per warehouse and actor, as the existing unique constraint is. The request hash is the SHA-256 hex of the canonical JSON of the schema-validated payload: keys sorted, `undefined` omitted, non-JSON values rejected. Command name and target are compared as columns. Any difference gives 409 `IDEMPOTENCY_CONFLICT`. The operation's `reason` is derived from the payload, so it is covered by the hash. Routes check membership with any role before the kernel, so non-members never wait on the lock. The kernel then enforces the command's roles under the lock.
  - **Outcomes.** New column `operations.outcome`:
    - `APPLIED` returns 200 or 201;
    - a committed business hold is `HELD` and always 200.

    A thrown error rolls everything back and records nothing. A retry with the same key after a failure therefore executes afresh, which is safe because nothing was applied.
  - **Replay and lookup.** Replay requires the same user, still active, with a live session and an active membership of any role. It does not recheck role, assignment or state, writes nothing and returns `replayed: true`. `GET /api/v1/warehouses/:warehouseId/operations/:key` returns only the caller's own operation. Another actor's key, or an unknown one, gives 404 with a "retry with the same key and payload" message. Both use the shared `commandResponseSchema` envelope.
  - **History rows.** The `audit_events → operations` foreign key is `DEFERRABLE INITIALLY DEFERRED`. History written during execution references the operation row that is inserted last, which keeps `operations` append-only with no UPDATE. The reference is still checked at commit. Later history tables that reference operations, such as ledger movements, use the same convention.
  - **Time.** `operations.created_at` and `audit_events.created_at` are the injected clock's instant, read after the warehouse lock. One command therefore has one time, and the order of those times follows the lock order. The business date is that instant's calendar date in the warehouse's IANA time zone (`localDate`, plus `addDays` for date arithmetic).
  - **Errors.** Kernel-local mapping of `55P03` (lock timeout) and `40P01` (deadlock) to 503 `SERVICE_UNAVAILABLE`, with the message "Retry the same request with the same Idempotency-Key". Auth is unchanged, as D-031 says. A missing or malformed `Idempotency-Key` gives 400.
  - **Constraints added by migration `CommandKernel1797206400000`.** Outcome values; status 200 or 201 (HELD only with 200); command name format; target length; 64-hex request hash; reason length; audit entity-type and action formats. Runtime grants are unchanged.
  - **Tests.** Integration global setup drops and re-migrates the `wms_test` schema on every run, so rows left by earlier runs cannot block migrations.
- **Rationale:** The smallest mechanism that meets D-023–D-026 with database-enforced atomicity. Without deferral, the append-only operation row would need either a later UPDATE or a separate results table. The integration tests show that each mechanism is necessary: removing the warehouse lock, the command and target comparison, the actor revalidation, or the post-lock clock read each fails the intended tests (TEST_PLAN §8).
- **Consequences:**
  - INV-CORE and later commands must run through the kernel and write only through `ctx.manager`.
  - Membership and role changes must become kernel commands, so that they take the warehouse lock.
  - Not included in FOUNDATION-002. These are deferred, and the owner has not expanded the task; see PROGRESS, "Deferred from FOUNDATION-002":
    - a read-only REPEATABLE READ snapshot helper;
    - a `Retry-After` header;
    - client-side persistence of pending keys.
- **Status note (2026-12-14):** Codex's independent review of `93893a7` passed with no material findings ([report](reviews/FOUNDATION_002_REVIEW_CODEX.md)); FOUNDATION-002 was merged through PR #2 (owner-reported).

### D-034 — INV-CORE inventory implementation conventions
- **Status:** **Provisionally accepted** (owner, 2026-12-14), pending independent validation. Proposed by Claude Code in INV-CORE, 2026-12-14.
- **Date:** 2026-12-14
- **Context:** ARCHITECTURE §2–§5 and D-019–D-028 fix the inventory model. INBOUND and RESERVE-ADJUST will build on it in parallel, so the implementation choices below need to be fixed now. They implement the accepted model and add no business policy. The full contract is in [INV_CORE_CONTRACTS.md](INV_CORE_CONTRACTS.md).
- **Decision:**
  - **Ledger-only stock.** The runtime role may INSERT balances, always empty (trigger), but cannot UPDATE them. A movement INSERT applies its quantity to both endpoints through the SECURITY DEFINER trigger `apply_inventory_movement`, and `quantity >= 0` rejects over-withdrawal (INV-01). The ledger projection therefore equals the balances by construction, and a balance's version counts its movements.
  - **Warehouse ownership in keys.** Every table carries `warehouse_id`, and references are composite FKs `(x_id, warehouse_id)`, or `(x_id, lot_id)` where both movement endpoints, the commitment source and custody must hold the same lot. Primitives also return 404 for another warehouse's ids.
  - **Commitment custody at COMMIT.** A deferred constraint trigger checks F = Σ balances with that `commitment_id`, so a command records the movement and the bucket change in either order. Commitment identity and Q are immutable, and rows are never deleted.
  - **Claims derived from tasks.** There is no claims table. Claiming statuses are OPEN, IN_PROGRESS and EXCEPTION; remaining = planned − confirmed − closed_short. Every task type except PICK holds an independent source claim. Frozen = the balance is referenced by an OPEN exception.
  - **Placement.** `assertPlacement` has two modes. NEW_CLAIM adds the quantity. CONFIRM adds nothing net and rejects a location already over a limit. Unidentified goods count as occupancy, as another SKU in STORAGE, and as unknown weight.
  - **Exceptions table now.** A minimal `exceptions` table, with a format-checked `type` label, unidentified-custody counters and a no-resolve-with-custody check, is created in INV-CORE because frozen balances, unknown occupancy and IDENTIFICATION movements depend on it. Workflow slices own the labels and the resolution commands.
  - **Ledger as physical audit.** Movements (with operation, actor and time) are the audit trail of physical changes. `audit_events` record master-data, commitment, task and exception changes.
  - **Identifiers and numbers.** Codes and identifiers are stored upper-case, and scans are matched after trim + upper-case. An active identifier never equals a SKU code. Updates are full replacements with `expectedVersion` (409 STALE_VERSION); codes cannot change. Quantities and grams are checked safe integers; money and metres are exact decimal strings.
  - **Reads.** Manager-only. Each multi-query view runs in one `REPEATABLE READ READ ONLY` snapshot (`readSnapshot`), on the business date of the read instant in the warehouse's time zone. Reads compute expired and frozen state and never write.
  - **Parallel work.** Migration ID blocks and module ownership are in [INV_CORE_CONTRACTS.md](INV_CORE_CONTRACTS.md) §10.
- **Rationale:** Each rule that one row or one reference can express is enforced by the database, so a later workflow handler cannot silently create, lose or misattribute stock. Cross-row rules (eligibility, claims, capacity and weight with pending work) run under the warehouse lock and are checked by the invariant oracle. Deriving claims from tasks avoids a second copy of claim state that could drift.
- **Consequences:**
  - Workflow slices change stock only through the primitives (§3 of the contracts page), and must pair every F change with its movement.
  - No endpoint edits stock directly.
  - The three open readings (blocked-location eligibility, unidentified goods in STORAGE, unknown-age gains) are settled by the owner in D-035.

### D-035 — INV-CORE business-policy dispositions
- **Status:** **Accepted** (owner, 2026-12-14, [handoff](handoffs/INV_CORE_PUBLICATION_PROMPT.md)). Implemented in INV-CORE by Claude Code.
- **Date:** 2026-12-14
- **Context:** INV-CORE raised three readings for the owner (D-034, [contracts](INV_CORE_CONTRACTS.md) §11). This also resolves the open unknown-receipt-age item in REQUIREMENTS §8 and ARCHITECTURE §2.
- **Decision (owner policy):**
  1. **Blocked locations** prohibit new putaway and new allocation. Existing physical stock and commitments remain accountable. Affected commitments require controlled operational resolution.
  2. **Unidentified goods** follow BP-14 and accepted clarification A. A placeholder representation is permissible only for restricted unidentified custody, with:
     - occupancy accounted for;
     - no normal allocation;
     - unknown-weight handling under BP-01;
     - manager identification;
     - atomic conversion preserving the original arrival age.
  3. **Positive adjustments with unknown receipt age** use distinct adjustment-origin provenance. They record the actual discovery time without inventing an original receipt age. Expiry-controlled goods without verified mandatory metadata remain restricted. Eligible non-expiry-controlled unknown-age layers sort after known-age layers, with deterministic tie-breaking.
- **Implementation in INV-CORE (minimal):**
  - Policy 1: eligibility reason LOCATION_BLOCKED; placement already refused blocked destinations.
  - Policy 2: unidentified goods stay exception custody, which is never a balance; that representation was already in place. Added `identifyUnidentified`, which is manager-only and converts atomically into RESTRICTED custody with the exact arrival time. The database repeats the arrival-time and restricted-custody rules.
  - Policy 3: `lots.origin` and `discovered_at`, with `received_at` nullable only for ADJUSTMENT layers; `createAdjustmentLayer`; eligibility reason MISSING_METADATA; allocation order `received_at NULLS LAST, discovered_at NULLS LAST, balance id`.
  - Details: [INV_CORE_CONTRACTS.md](INV_CORE_CONTRACTS.md) §2, §3, §6 and §11.
- **Left to consuming slices:**
  - stopping normal work from blocked sources, and resolving affected commitments (RESERVE-ADJUST, OUTBOUND, RECOVERY);
  - the manager-only identification command and its UI (INBOUND);
  - the authorized adjustment command (RESERVE-ADJUST, FR-010).
- **Readings where the policy is silent (Claude Code; owner to confirm):** only expiry-controlled SKUs may lack metadata, so batch-only SKUs still need their batch. Verified-expiry layers of unknown age are eligible and sort after known-age layers of the same expiry. Identification requires full BP-11 metadata.
- **Consequences:** The contracts stay frozen for INBOUND and RESERVE-ADJUST. Changing any of these rules needs a new decision.

### D-036 — Abnormal incomplete or identity-uncertain actual departure
- **Status:** Open — owner decision required; no new policy approved.
- **Date:** 2026-12-14
- **Context:** OUTBOUND + RECOVERY implements D-022/ARCHITECTURE §3. The approved design explicitly leaves terminal treatment of incomplete or identity-uncertain actual departure to the owner.
- **Current approved behavior:** Record a physical exception and block normal execution. Implementation retains last verified custody, records the observation, holds the order and refuses recovery/departure resolution while this exception is open. Verified complete departure uses the existing shared shipment/deduction guard.
- **Owner question:** What verified reconciliation and terminal order/shipment treatment should represent goods that actually departed incompletely or whose identity cannot be established? No partial-shipment or automatic reversal policy is invented here. This does not block unrelated normal operations.
- **Owner disposition (2026-12-15):** The current fail-closed behaviour is accepted as a **submission limitation**. The final departure reconciliation policy **remains unresolved**, so this decision stays open.

### D-037 — Production image built from a root Dockerfile
- **Status:** **Accepted** (owner, 2026-12-15), **subject to actual hosted validation**. Proposed by Claude Code, 2026-12-14. Not a change to D-018. (The hosting references here first said D-016 by mistake.)
- **Date:** 2026-12-14
- **Context:** D-018 chose Railway but not how the app is built there. The repository had no tested way to run the production build outside a developer machine.
- **Decision:** One multi-stage `Dockerfile` (Node 24.24.0, frozen lockfile, production dependencies only, non-root user) that serves the API and web app. Migrations and the seed stay outside the app service. Service settings are entered in Railway's dashboard.
- **Alternatives:** Railway's automatic builder, which cannot be rehearsed locally in the same form. `railway.json`, which [Railway no longer accepts for new services](https://docs.railway.com/config-as-code).
- **Consequences:** The same image runs locally (`pnpm test:image`) and on any container host. The base image needs occasional updates. Its behaviour on Railway is unverified.
- **Acceptance condition (2026-12-15):** Until the hosted deployment and smoke test pass ([DEPLOYMENT](DEPLOYMENT.md#checklist)), the Railway part remains unproven. If it fails there, the owner revisits this decision.

### D-038 — Manager screens: record pages, and drawers for commands
- **Status:** Proposed by Claude Code; owner approval required. No business rule, contract or dependency changes.
- **Date:** 2026-12-14
- **Context:** Forms, tables and recovery tools shared long pages, so the next step was hard to find.
- **Decision:** Each order has its own page. Short commands open in a drawer, and destructive ones in a confirmation dialog, both on the browser's native `<dialog>`. A command that changes goods or orders saves its Idempotency-Key and exact request before sending. If the answer is lost, the page offers only an exact retry or a status check and blocks other commands on the same goods or order, also after navigation or a reload (D-024). After a lost answer, a refused retry settles the command only if the refusal proves that the key was never recorded. A saved command belongs to one user and is never sent or looked up as another. Icons are a small local set.
- **Alternatives:** A component library and an icon package, which add dependencies for parts the browser already provides.
- **Consequences:** New command forms use `CommandDialog`. Where a repeat could count goods twice, use `usePendingCommand`; the in-memory `useCommand` is only for changes protected by a version, a unique code or a task state.
- **Amended while still proposed (2026-12-15):** the first version claimed that a hook mounted outside the drawer was enough. Codex disproved that ([UX-01](reviews/PRODUCT_UX_REVIEW_CODEX.md)) and advises approval only after it has checked the corrections. The two sentences on refused retries and on the user were added after the [final revalidation](reviews/FINAL_RELEASE_REVALIDATION_CLAUDE.md) (RV-01, RV-02).
- **Status (2026-12-15):** Still pending (owner). Not approved while RV-02 is open.

### D-040 — Visual direction of the manager and worker screens
- **Status:** **Accepted** (owner, 2026-12-15), with the documented visual limitations below. Proposed by Claude Code, 2026-12-14.
- **Date:** 2026-12-15
- **ID note:** Proposed in [VISUAL_DESIGN_SPEC](VISUAL_DESIGN_SPEC.md) §8 as "D-039". That number was already used by Codex for "Scoped formatting and backend refactor review conventions" on `codex/engineering-standards` (`7dc4a2a`). That proposal was never adopted, and its text is preserved [as evidence](reviews/evidence/engineering-standards/D039_AT_7dc4a2a.txt). To keep IDs unique, the visual direction is recorded as **D-040**. Older documents that say "D-039 (visual direction)" mean this decision, and they are left as written.
- **Context:** FR-030 and the visual interface on `claude/visual-wms` needed one set of rules for colour, figures and charts. They present existing data only.
- **Decision:** The rules of [VISUAL_DESIGN_SPEC](VISUAL_DESIGN_SPEC.md) sections 3 to 6 are the visual direction. The tighter limit decides the colour. There is no health score. There are three kinds of figures. There is no step line for cancellations.
- **Consequences:**
  - No business rule, contract or dependency changes.
  - Codex reviewed application `c226022` independently: visual verdict **PASS WITH LIMITATIONS** ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md), merged unchanged from `codex/ux-review` `cfc4c4e`). All five corrections VQ-01 to VQ-05 passed.
  - The independently reported limitations stay open:
    - **FVA-01:** the contrast of floor-plan tile borders is insufficient.
    - **FVA-02:** the labels of the numerator of zone capacity are ambiguous.
    - **FVA-03:** a large floor plan has usability limits.
  - This is not a claim of full accessibility compliance (NFR-008 stays deferred), and not overall release acceptance.

### D-041 — Manual reconciliation of uncertain inventory operations
- **Status:** **Approved as a design direction** (owner, 2026-12-15). **Not implemented and not validated.** It corrects nothing in the application candidate `c226022`.
- **Date:** 2026-12-15
- **Context:** In several places the system cannot be certain whether, or how, an inventory operation took effect: a command whose answer was lost (D-038, RV-02), and an incomplete or identity-uncertain departure (D-036).
- **Direction:** The owner prefers **manual reconciliation** of uncertain inventory operations, with a person settling them, over automatic resolution. No mechanism, screen, role, permission or business rule is defined by this entry.
- **Consequences:**
  - Current behaviour is unchanged. D-038 is still pending, and D-036 is still open for its final policy.
  - **RV-02 stays an open release blocker.** This direction neither closes it nor shows how it will be closed.
  - Implementing it needs an approved requirement and design, then tests and an independent review.

### D-042 — A command key is applied at most once per warehouse
- **Status:** **Accepted in principle** (owner, 2026-12-15). **Implementation deferred. Not implemented and not validated.** Current behaviour (keys unique per user, D-024, ARCHITECTURE §4) is unchanged until an implementation is approved, reviewed and merged.
- **Date:** 2026-12-15
- **Context:** The server looks a key up for its own user only, so a saved command sent under another user's session runs as a new command. That is the structural cause of RV-02. Only a browser check prevents it today ([assessment](RELEASE_SAFETY_01_ASSESSMENT.md), G1, C1).
- **Invariant:** In one warehouse, a key is applied at most once, whoever sends it. When the key already exists under another user, the command is refused with the existing `IDEMPOTENCY_CONFLICT` and nothing is executed. The refusal keeps the browser's command Uncertain; a new error code would let the browser treat it as proof that nothing was recorded.
- **Consequences:** When implemented, it narrows ARCHITECTURE §4's lookup rule and supplements D-024 without changing replay. It needs integration tests, including parallel use of one key by two users, and an independent review. It prevents double application, not wrong attribution. **RV-02 stays open.**

### D-043 — No browser-only discard of an uncertain command
- **Status:** **Approved as a product direction** (owner, 2026-12-15). **Not implemented.** The *Discard* button in `c226022` remains until an implementation is approved.
- **Date:** 2026-12-15
- **Context:** After a lost answer, the browser offers *Discard* once the status check finds no record. The server states that this is not proof of failure, the original may still be applied later, and the decision is not audited ([assessment](RELEASE_SAFETY_01_ASSESSMENT.md), G2, C3). This applies D-041.
- **Direction:** The screen distinguishes Confirmed, Rejected and Uncertain. An Uncertain command is never settled by the browser alone. It is settled by a stored outcome, by a refusal that proves nothing was recorded, or by authorized manual reconciliation.
- **Deferred with it:** an audited server-side void of an uncertain request (C2). It needs business requirements and design validation.
- **Open (owner):** without C2 or an interim manager-authorized path, a command that never reached the server cannot be closed and stays pending in that browser. Implementation of this direction waits for that decision.

### D-044 — "Operational Precision" visual refinement (UX-02)
- **Status:** **Approved** (owner and Central Command, 2026-12-15, as an exception to the feature freeze). Implemented by Claude Code; **not independently reviewed**.
- **Date:** 2026-12-15
- **Context:** The owner supplied the design specification with the assignment: premium enterprise SaaS (Stripe-like typography and figures, Linear-like component precision) at warehouse information density.
- **Decision:** The approved tokens are central CSS variables in `apps/web/src/index.css`: indigo primary `#635BDF` (hover `#5145CD`, active `#4539B8`), cool workspace `#F7F9FC`, midnight-navy manager sidebar `#192236` with an indigo active marker, and the five semantic foreground/background pairs, used by Badge, Notice and Stat through `tone.ts`. Page titles are 24px, primary figures 26–28px, section headings 15px, body 14px, tables 13px with 12px headers. Figures use tabular numerals.
- **Deviations, measured:**
  - Form controls use the "strong control boundary" `#8492A6` as their border, because `#CBD5E1` reaches only 1.48:1 against white. `#8492A6` reaches 3.16:1 on cards and 3.00:1 on the workspace. `#CBD5E1` is kept for secondary controls and decorative containers.
  - Inter is not bundled. The system stack (San Francisco on Apple devices) avoids a new font dependency on freeze day.
- **Unchanged:** layouts, routes, actions, metrics, thresholds, chart and floor-plan colours (D-040's data rules), worker flows. No dark mode.
- **iPhone Safari date input (V09):** native date inputs are reset so they cannot be wider than their form (`appearance`, `min-width: 0`, `max-width: 100%`, left-aligned value with a minimum height). The native picker stays. Verified only in Chromium; **the iPhone check is pending**.

### D-045 — Camera scanning on the worker's phone (UX-01)
- **Status:** **Approved** (owner and Central Command, 2026-12-15, as an exception to the feature freeze). Implemented by Claude Code; **not independently reviewed. The iPhone test is pending.** *Update 2026-12-15 (owner-reported): camera scanning works on the owner's smartphone on the hosted application. Which formats and failure modes were tried was not recorded.*
- **Date:** 2026-12-15
- **Decision:** Every `ScanField` gets a camera button. ZXing (`@zxing/browser` 0.2.1 with `@zxing/library` 0.23.0, MIT and Apache-2.0) decodes QR, Code 128, Code 39, EAN-13/8, UPC-A/E and Data Matrix on the device. It is loaded only when the scanner opens, and the rear camera is preferred. A decoded code only replaces that field's text. Nothing is submitted, and validation, Confirm and the pending-command behaviour are unchanged.
- **Why ZXing:** iPhone Safari has no `BarcodeDetector`, and ZXing decodes from the camera stream in any browser with `getUserMedia` over HTTPS. Native `BarcodeDetector` was not used even where available, so behaviour is the same everywhere.
- **Rules:**
  - Each session gives one result. The camera is released on a result, on close and on unmount, also when it starts after the dialog closed.
  - A label holding several values (GS1 control characters) is refused, not parsed. No composite-label rules exist, and none were invented.
  - Refused permission, no camera, a busy camera, an insecure page and an unsupported browser each explain themselves and offer typing.
- **Demonstration labels:** `docs/demo/demo-labels.html` (`pnpm demo:labels`) has a Code 128 and a QR code for each demo location, SKU code, product barcode and batch. Every code comes from `apps/api/scripts/demo.ts`. The product barcodes (`8900000000011` …) are printed as Code 128, not EAN-13, because their check digits are not valid EAN-13.
- **Consequences:** two runtime dependencies, about 121 kB gzip in two chunks that load only when a scanner opens (the main bundle is unchanged apart from the button). No backend, API, contract or migration change.

### D-046 — Spatial operations: control tower refinement and a 3D schematic (UX-03)
- **Status:** **Approved as a direction** (owner, 2026-12-15, assignment "UX-03 Spatial Operations", as an exception to the feature freeze). Implemented by Claude Code on `claude/visual-wms-3d`; **not independently reviewed, not deployed**. *Update 2026-12-15: UX-03A-R1 accepted by the owner; deployed by the owner in `c0e8b48`, and the control tower and 3D view approved visually on the hosted application. Still not independently reviewed.*
- **Date:** 2026-12-15
- **Context:** The owner asked for a clearer control tower and a 3D view of the floor plan, with the 2D plan and the table kept. The assignment mentions an attached UX-03 specification and two reference images. **They were not received.** The written assignment was used as the specification, and the owner should compare the result with the attachment.
- **Decision:**
  - **Control tower (UX-03A):** each zone card leads with units stored in the zone, then units on the way and unidentified. Below that, a separate "Location utilization" strip has one mark per location, with the existing classes. Zone quantities are never turned into a zone percentage, trend or score. Needs attention becomes a compact feed with the same items, severities and links, and an item count only when every source has loaded.
  - **3D view (UX-03B/C):** `three` 0.187.0 and `@react-three/fiber` 9.8.2 (both MIT), loaded only when the 3D view opens. The 2D plan stays the default view.
  - **Layout:** an **illustrative logical schematic**, not a measured plan. `spatial/layout3d.ts` is a pure function of the configured zones and locations: flow bands In → Storage → Out, then zone, aisle, rack, level and code. Places without position data get generic floor pads. The optional stored coordinates (FR-024) are not used. Nothing is specific to the demo warehouse.
  - **Business state:** `view-modes.ts` is shared by the 2D plan, the 3D view and the table. It covers the utilization, held-stock, active-work and one-product modes, using the existing `loadStep` classes. Rendering only maps its fills to colours.
  - **State:** selection, mode, product, zone filter and the inactive toggle live in the URL, so 3D, 2D and table share them. In 3D the details appear beside the scene. The 2D plan and the table keep their drawer.
  - **Fallbacks:** a WebGL check runs before loading. An error boundary covers a renderer that fails to start, and a lost graphics context is caught. Each offers the 2D plan, the table and, where useful, Try again. Unmounting frees the renderer, geometries and materials.
  - **Access:** the keyboard can move, select, clear, zoom and reset, and changes are announced in a live region. The table remains the full non-visual alternative.
- **Deviations and interpretations:**
  - Drei was evaluated and not used. Its install would have brought about 20 transitive packages (video streaming, face tracking, GPU detection). `MapControls` from three's addons and HTML labels cover the need.
  - The 2D plan, not 3D, stays the default, so the change is reversible without moving anyone.
  - Constrained rotation is ±60° around the home direction, with the view between 18° and 66° from vertical.
- **Consequences:**
  - The 3D chunk is 949.99 kB (250.35 kB gzip), downloaded only when the view opens. The main bundle grows from 740.20 kB to 763.05 kB (215.40 to 222.26 kB gzip).
  - No backend, API, contract, migration or workflow change.
  - Shadows switch off above 1,200 places.
  - Software rendering (no GPU) is slow on large warehouses; see [TEST_PLAN](TEST_PLAN.md) UX-03.
- **UX-03A-R1 (2026-12-15, owner specification, supersedes the UX-03A presentation; screenshot accepted by the owner the same day):** the owner rejected the first control tower presentation and supplied a concrete one.
  - KPI cards: radius 10, padding 16, 12px label, 30px figure, 12px note.
  - Zone cards sit flat on the workspace, not inside a panel. Each has an icon taken from the zone's flow area, or from a capability every location shares (CHILLED, CHEMICAL), and falls back to a generic icon.
  - Each zone card has location rows: code, a thin bar and the location's own percentage or state. The four most pressing come first, with the rest linked; counts by state cover every location.
  - Needs attention is one surface with separated rows.
  - Still no zone-level percentage. The data, ranking and links are unchanged.
  - The narrow-screen order (Needs attention first) is kept from D-040.

### D-047 — `assessment/final` as the authoritative submission branch
- **Status:** **Proposed** (Claude Code, FINAL-DELIVERY-01, 2026-12-16). Needs the owner's approval, which is also needed for the tag, the default branch and closing PRs.
- **Context:** The submitted application `c0e8b48` was on `claude/visual-wms` and `claude/visual-wms-3d`, and five open PRs (#4 to #8) held earlier states of it. `main` holds only PRs #1 to #3. An evaluator had no single place to start.
- **Decision:** `assessment/final`, created from `c0e8b48`, holds the submission; its later commits change documentation only. Proposed tag `v1.0.0-assessment` on its final head. Recommended: make it the default branch for the assessment, and close PRs #4 to #8 as superseded without deleting branches. `main` is not merged into; RV-02 and incomplete independent acceptance keep that decision for later.
- **Consequences:** No history is rewritten or deleted. Every branch except `codex/engineering-standards` is contained in it; that branch's unadopted formatter configuration stays there. Details: [SUBMISSION](SUBMISSION.md).

### D-048 — Experimental deterministic automatic assignment (AUTO-01/02)
- **Status:** Proposed implementation details by Codex under the owner's explicit authorization to implement AUTO-01/02 (2026-12-16). Independent review pending; no assessment decision superseded.
- **Decision:** Retain the existing warehouse-lock transaction and task.assign handler. Automatic assignment considers only unassigned executable OPEN tasks; manual task.assign suppresses automatic allocation for that command. Available means an explicit per-membership auto-availability flag, initially false. Existing user/membership checks remain authoritative; all roles can opt in, preserving BP-18.
- **Ranking:** oldest created_at, task ID; then fewest OPEN/IN_PROGRESS/EXCEPTION tasks, user ID. Increment workload during each pass. Existing tasks have no priority field. No type preference or inferred qualifications.
- **Integration:** optional command-runner after-execute hook, injected by the application, runs once before operation persistence. Read-only task-type executable providers fail closed for unknown types. Worker eligibility can narrow candidates per task. Explicit manager allocation works in either mode. Manual unassignment is preserved for its command; a later lifecycle pass may allocate it.
- **Consequences:** no scheduler/dependency lifecycle; time-only changes need manager allocation. Original command results describe the handler snapshot; refreshed GETs show subsequent automatic assignments. Audit events share the initiating operation and actor, marked automatic with trigger and ranking evidence. New migration AutoAssignment1797811200001. D-048 may collide with the parallel replenishment branch and must be reconciled at integration.

---

## Experimental extension — dedicated replenishment (`claude/replenishment`, 2026-12-16)

> **Not part of the assessment submission** (`v1.0.0-assessment`, D-047). The owner authorized this optional phase on 2026-12-16 and split it: Claude Code implements REP-01 to REP-05; Codex implements automatic assignment (AUTO-01/02) on `codex/auto-assignment` and records D-048 (possibly D-049). D-050 to D-054 are therefore used here; reconcile at integration. All five are **Proposed**: the owner accepts or rejects them.

### D-050 — Picking strategy and storage roles
- **Status:** Proposed (Claude Code, REP-01, 2026-12-16)
- **Context:** FR-007 (Approved P1) asks for dedicated replenishment while P0 picks directly from eligible storage. The extension must not change the assessment behaviour by default.
- **Decision:** a warehouse setting `picking_strategy`, `DIRECT` (default, the assessment behaviour) or `DEDICATED`, versioned by `replenishment_version`. A boolean `locations.forward_pick`, allowed only on `STORAGE` (CHECK), marks a pick face; every other `STORAGE` location is reserve. No new location type, so every existing rule (capabilities, homogeneous single-SKU storage, capacity and weight, blocked/inactive) applies unchanged. A pick face cannot change type (catalog 409 `IN_USE`), and cannot return to reserve while an enabled policy or active replenishment work uses it.
- **Rationale:** the smallest change that keeps DIRECT warehouses byte-for-byte on the old code path and reuses the placement rules.
- **Consequences:** migration `Replenishment1797897600000`; switching strategy affects new allocations only (existing commitments keep their stock).

### D-051 — Replenishment policies and the REPLENISHMENT task and movement
- **Status:** Proposed (Claude Code, REP-01/REP-03, 2026-12-16)
- **Decision:** `wms.replenishment_policies`: one per pick face (UNIQUE warehouse, location), with SKU, `min_quantity` ≥ 0 < `max_quantity`, `enabled`, `threshold_enabled`, `demand_enabled`, `version`. Creation and update validate: active SKU; active forward-pick STORAGE (a temporarily blocked face is accepted, and planning reports it BLOCKED); compatible capabilities; the face holds no other SKU (homogeneous); max ≤ unit capacity; with a weight limit, max × unit weight within it, failing closed when the weight is unknown. New task type `REPLENISHMENT` (one source balance, lot, SKU, destination pick face, planned quantity, no order or commitment; policy, trigger and planning basis stored on the task under a shape CHECK) and new internal movement type `REPLENISHMENT`. Execution uses the generic task lifecycle and one registered confirm handler.
- **Rationale:** the task model already expresses a claimed single-line move (PUTAWAY); a distinct type keeps reports, invariants and the assignment contract explicit.
- **Consequences:** source claims and destination incoming are the existing task-derived claims; no new claim mechanism.

### D-052 — Deterministic planning
- **Status:** Proposed (Claude Code, REP-02, 2026-12-16)
- **Decision:** per enabled policy in a DEDICATED warehouse:
  - level = pick-face available (eligible, not reserved or claimed) + incoming (remaining of active REPLENISHMENT tasks to the face).
  - MIN_MAX fires when level < min and asks for max − level.
  - DEMAND fires when shortfall = demand − pick-face available − incoming > 0, where demand = OPEN order lines + deficits (D) of RESERVED/RELEASED orders for the SKU. The shortfall is shared across the SKU's faces in policy order.
  - One need per policy: the larger of the two. It is bounded by room = min(max, unit capacity, weight limit) net of all physical stock and pending incoming.
  - Sources: eligible ACCEPTED reserve balances (not forward-pick) in the allocation order (FEFO, then FIFO), net of claims; one task per source balance.
  - A need with no room is NO_ROOM, with no source SHORTAGE, partly covered PARTIAL; each is reported with an explanation, never planned as impossible work.
  - Planning creates claims only; stock moves only on a worker's scanned confirmation.
  - Duplicates are prevented because incoming counts toward the level and the command runs under the warehouse lock.
- **Triggers:** the manager command `replenishment.plan`, and automatically (same transaction, audited `automatic: true`) after a held reservation (`ORDER_HELD`), an applied reservation (`ORDER_RESERVED`), a PICK confirmation (`PICK_CONFIRMED`) and a REPLENISHMENT confirmation (`REPLENISHMENT_CONFIRMED`).
- **Rationale:** simple, explainable rules over AI optimisation, as the task required; one evaluation serves preview and command, so what the manager sees is what is created.

### D-053 — Outbound dependency: pick faces only, orders wait for replenishment
- **Status:** Proposed (Claude Code, REP-04, 2026-12-16)
- **Context:** dependent picking must be executable only when stock has arrived, without dependency cycles or permanently blocked work, and without changing the accepted commitment semantics (Q = S + F + D + H + R).
- **Decision:**
  - In a DEDICATED warehouse, allocation of a SKU with an enabled policy uses only eligible stock at forward-pick locations. Other SKUs, and DIRECT warehouses, allocate as before.
  - A reservation that does not fit is HELD (whole order, unchanged) with the reason `Waiting for replenishment: <SKU> needs <n> at its pick faces; <m> available there.`, and demand planning runs at once.
  - The order stays OPEN with no commitments, so no pick task exists until the stock is at the face.
  - Each REPLENISHMENT confirmation re-reserves waiting OPEN orders of that SKU, in the worker's transaction, with the manager's own allocation command. The queue is strictly FIFO per SKU: the first order whose demand is above the face's stock stops it.
  - Two kinds of order are passed over instead of blocking the queue: one larger than all its pick-face maxima together (flagged `exceedsPickFaceCapacity`, needs a manager) and one held by another SKU.
  - Release, which creates pick tasks, stays an explicit manager command (FR-008).
- **Alternatives rejected:** reserving against reserve stock and transferring the commitment on arrival, because it changes frozen commitment semantics; automatic release, because it changes FR-008.
- **Consequences:** an automatic reservation is audited `order.reserve-after-replenishment` under the worker's operation. An order whose single line exceeds the pick-face maxima can never be reserved whole under dedicated picking: this is reported, not solved.

### D-054 — Integration contract for automatic assignment
- **Status:** Proposed (Claude Code, REP-03, 2026-12-16)
- **Decision:** replenishment does not assign work. Tasks are created OPEN and unassigned and are assigned with the existing `task.assign`. For a generic assigner (AUTO-01), `replenishmentExecutability(db, warehouseId, taskId, businessDate)` is read-only and returns `{ executable, reasons }`. Eligibility data: the SKU's required capabilities, the source and destination zones, any active member. Every creation point is `applyPlan`. Details: [REPLENISHMENT_HANDOFF](REPLENISHMENT_HANDOFF.md) §2.
- **Rationale:** keeps the branches independent; replenishment works with manual assignment before integration.

---

## Operational automation integration (`feature/operational-automation`, INT-01, 2026-12-16)

> Integrates `claude/replenishment` (`d1144a0`) and `codex/auto-assignment` (`cbae9b2`) on the frozen baseline `f4fbd7d`. **Not part of the assessment submission**; not merged into `main`, not deployed. ID reconciliation: D-048 is Codex's; D-049 was reserved by Codex and is unused; D-050 to D-054 are Claude Code's. Handoff: [OPERATIONAL_AUTOMATION_HANDOFF](OPERATIONAL_AUTOMATION_HANDOFF.md).

### D-055 — Owner-approved operational directions (INT-01)
- **Status:** **Accepted** as owner direction. Source: the owner's INT-01 task, 2026-12-16; Claude Code only records it here.
- **Decision (verbatim from the owner's task):**
  - Direct picking remains the default.
  - Dedicated picking is explicitly configurable.
  - Waiting orders may be automatically reserved after successful replenishment.
  - Picking release remains an explicit manager operation.
  - Automatic assignment applies to executable replenishment and picking tasks when enabled.
  - Manual assignment remains available.
  - The known limitation for demand exceeding the combined configured pick-face maxima is preserved and documented.
- **Scope:** these directions only. They are consistent with D-048 and D-050–D-054, but the design detail of those decisions (ranking, planning rules, FIFO queue, contracts, schema) is **not** approved by this entry; they stay Proposed until the owner reviews them.

### D-056 — Integration of replenishment with automatic assignment
- **Status:** Proposed (Claude Code, INT-01, 2026-12-16)
- **Decision:**
  - **Merge:** both branches are merged into `feature/operational-automation` with `--no-ff`, replenishment first, so both histories are kept.
  - **Migration order:** `AutoAssignment1797811200001` then `Replenishment1797897600000`, by timestamp. They are independent.
  - **Provider:** the REPLENISHMENT executable-state provider is the read-only `replenishmentExecutionReason`, registered in the assignment engine's provider map (`assignment.service.ts`). It runs after the engine's generic checks and adds the replenishment-specific refusals: expired, frozen, short or untraceable reserve stock; blocked or inactive source or pick face.
  - **One transaction:** the assignment pass (`afterExecute`) runs after the command handler and therefore after replenishment's in-transaction effects (automatic planning, automatic reservation of waiting orders). Tasks those effects create are assigned in the same transaction and attributed to the initiating command.
  - **Picking release:** `order.release` without an assignee leaves its PICK tasks to the pass.
- **Rationale:** reuses both agents' accepted extension points without new mechanisms. Both features stay independently switchable (assignment mode; picking strategy), with the assessment defaults.
- **Consequences:**
  - A worker's replenishment confirmation can, in one transaction, reserve a waiting order, plan more work and assign it.
  - Assignment ignores location and travel.
  - Time-only changes (an expiry passing) need the manager's **Allocate**.
  - Limitations: [OPERATIONAL_AUTOMATION_HANDOFF](OPERATIONAL_AUTOMATION_HANDOFF.md) §9.

### INT-02 correction notes on proposed D-050–D-054/D-056 (2026-12-16)

Owner explicitly requests REVIEW-REP-01 remediation; these design details remain **Proposed**, not Accepted. R01 clarifies D-052/D-053: one shared configured maximum is the minimum of policy maximum, unit capacity and known whole-unit weight capacity. Oversized reporting and waiting-order progression use the same bound as planning. Temporary occupancy, claims, blocking and inactivity do not reduce that configured bound and cannot justify overtaking FIFO. Missing weight remains a fail-closed placement/planning condition; it does not prove an order permanently impossible. No allocation, commitment or ledger mechanism changes. Alternatives: rejecting all later capacity edits would remove supported behavior; separate calculations caused the reviewed inconsistency.

INT-02 R02 clarifies proposed D-050/D-054: both directions of a role transition protect affected outstanding work. Promotion to pick face is refused while outgoing replenishment is OPEN, IN_PROGRESS or EXCEPTION. Execution and the assignment provider recheck reserve role, including records a pre-correction version could have created. No task, assignment or physical stock is automatically cancelled or changed to permit a role edit.

### D-057 — INT-02 owner-authorized directions and autonomous scope
- **Status:** Accepted **as owner directions only** (INT-02 amendment, 2026-12-16). D-048, D-050–D-054 and D-056 design details remain Proposed.
- **Directions:** existing warehouses default DIRECT/MANUAL; dedicated picking is explicit; deterministic threshold/demand planning and authoritative inventory constraints; automatic reservation after replenishment, explicit manager picking release; executable-task assignment uses existing eligibility/availability and lower active-task workload with deterministic ties; preserve existing assignments/manager overrides and reservations across strategy changes; document oversized-order limits; no invented skills or shift scheduling.
- **Scope:** implement the four independent review corrections, validate isolated operational/migration/baseline compatibility, prepare release/rollback instructions and push the experimental candidate without routine approvals. No hosted migration/deployment, assessment/tag/source-branch changes or unrelated features. An optional rich-data integration requires a separate experimental branch after this candidate passes; do not wait for it. Substantive choices beyond these directions remain Proposed.

INT-02 R03 clarifies proposed D-051: disabling is permitted even when an existing policy's location/SKU is unusable. Threshold shape, identity, version, authorization and audit remain enforced. Creation/enabling perform the full placement/configuration validation. This avoids requiring reactivation or a warehouse-wide strategy switch just to stop one policy; disabling does not cancel existing work or release its claims.

INT-02 R04 clarifies proposed D-052: planning feedback reports task creation separately from unresolved shortages, blocking and insufficient capacity. It does not infer assignment status from the pre-assignment command snapshot. No planning rule changed.
### D-058 — Rich demonstration data in its own warehouse, through the API
- **Status:** **Proposed** (Claude Code, DATA-01, 2026-12-16). IDs D-048 to D-057 are used on parallel branches (replenishment, auto-assignment, integration, INT-02).
- **Context:** DATA-01 asks for a rich multi-category dataset that never deletes, resets, replaces or duplicates existing demo data. A warehouse has a single active synthetic history, which a new upload replaces, and the assessment walkthrough checks exact figures in the DEMO warehouse.
- **Decision:** `pnpm demo:populate` creates a separate warehouse, FC01, with its own users (created only if missing, via the existing seed routine), and drives every change through the public API, signed in as those users. Each command has a deterministic idempotency key, so a re-run replays instead of repeating. The history is aggregated into weekly buckets to stay within the 1,000-row upload limit. Promotions are read-only forecast runs.
- **Consequences:** The assessment demo and its walkthrough are untouched. The data is real in the system's own terms (ledger, reservations, audit), not inserted directly. The order count of the synthetic history is understated. A run is slow the first time (about 3½ minutes, roughly 5,000 commands). Loopback-only and `*_demo`-only: hosted use needs a new owner decision. [Handoff](RICH_DEMO_DATA_HANDOFF.md)

---

## Workforce qualifications (`claude/worker-skills`, WF-03, 2026-12-16)

### D-059 — Skill-, zone- and equipment-aware assignment (WF-03)
- **Status:** Owner directions **Accepted** (the owner's WF-03 task, 2026-12-16, which supersedes D-057's "no invented skills" for this branch only); design details below **Proposed** (Claude Code). D-058 is DATA-01's, so this is D-059.
- **Decision:**
  - **Profile on the existing membership:** `skills text[]`, `zone_ids uuid[]`, `equipment text[]`. NULL skills or zones = unrestricted, the state of every existing member; an empty list = explicitly restricted to none. Equipment defaults to none.
  - **Zone requirement:** `zones.required_equipment text[]` (FORKLIFT, REACH_TRUCK), empty by default. It is mandatory for every member, unrestricted ones included. Recording an authorization stands for an externally established qualification; the application certifies nobody, and tracks no training or expiry.
  - **Skill map:** RECEIPT→Receiving, QC→Quality control, PUTAWAY and RECOVERY→Putaway and returns (recovery returns goods to stock; assumption), PICK→Picking, PACK→Packing, STAGE and DISPATCH→Staging and dispatch, REPLENISHMENT→Replenishment.
  - **Task zones:** the zones of the source balance and destination locations, so a movement needs both. A PACK uses its order's packing location and a DISPATCH its package's staging location.
  - **One check (`qualificationGaps`) in four places:**
    - the automatic engine filters on it before availability and workload ranking;
    - manual `task.assign`;
    - creation with an assignee (`insertTask`, outbound `newTask`);
    - `task.start`.
    Refusals are 409 `NOT_QUALIFIED` and list every unmet requirement. Started work may still be confirmed: refusing to record physical work already done would break inventory consistency, and a manager can still stop it through the existing exception flow.
  - **Manager overrides:** manual assignment still ignores availability and workload, but never qualifications.
  - **Commands:** `assignment.qualifications` (versioned by `auto_assignment_version`) and `assignment.zone-equipment` (versioned by the zone's `version`). Both are manager-only, need a reason, are audited, and report the unstarted assignments that lost a qualified assignee, without changing them.
- **Rationale:** reuses the membership, the task, D-048's engine and its audit trail. One additive migration (`WorkerSkills1797984000000`), no new table.
- **Consequences:** no shift scheduler, training records, certification expiry, equipment management or travel optimization.
