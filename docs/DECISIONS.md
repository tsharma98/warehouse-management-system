# Decision Log

Append-only. IDs `D-###` are unique and never reused. Do not edit an Accepted decision; add a new one that supersedes it.

**Status:** `Proposed` · `Accepted` (binding) · `Superseded by D-###` · `Rejected`.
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
