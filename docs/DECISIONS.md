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
