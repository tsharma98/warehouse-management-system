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
- **Status:** Provisionally accepted (owner, 2026-12-13); pending independent validation (Codex review, CI, hosted smoke test). Proposed by Claude Code in FOUNDATION-001.
- **Date:** 2026-12-13
- **Context:** Architecture requires verified, pinned LTS tooling (R-19). Registry checks on 2026-12-13 found newer majors than the architecture anticipated.
- **Decision:** Node 24.24.0 (`.nvmrc`, `engines` `>=24.11 <25`, `engine-strict`); pnpm 10.34.10 via `packageManager`; TypeScript 6.0.3; Express 5.3.0; TypeORM 1.1.4 with pg 8.23.1; Zod 4.6.7; React 19.3.1, React Router 8.5.4, TanStack Query 5.108.7, Vite 8.4.2, Tailwind 4.3.5 with shadcn/ui-style components kept in-repo; Vitest 5.1.2, Supertest 7.3.2, Playwright 1.66.0; ESLint 10 + typescript-eslint 8.75; PostgreSQL `17.12-alpine` locally and in CI. Exact versions in a frozen lockfile. Added small libraries: `@node-rs/argon2` (Argon2id, prebuilt binaries, no install scripts), `cookie-parser`, `express-rate-limit`, `helmet` (security headers), `tsx` (dev runner). No dependency lifecycle scripts run (`ignoredBuiltDependencies: esbuild`). GitHub Actions pinned by commit SHA.
- **Rationale:** Node 26 is also LTS, but the accepted target is 24 (supported to 2028). pnpm 12 is a new natively distributed CLI and pnpm 11 a recent major; 10.x is actively patched and widely supported by CI/hosting tooling. TypeScript 7 is excluded because typescript-eslint 8.75 supports `<6.1`. TypeORM 1.x is the maintained line (0.3 superseded). Supabase documentation indicates PostgreSQL 17 as the hosted default; the exact project version is unverified until the hosted smoke test.
- **Consequences:** Upgrades are explicit lockfile changes. Re-check the PG major and Railway Node support during the hosted smoke test.

### D-030 — FOUNDATION-001 implementation conventions
- **Status:** Provisionally accepted (owner, 2026-12-13); pending independent validation (Codex review, CI, hosted smoke test). Proposed by Claude Code in FOUNDATION-001.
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
