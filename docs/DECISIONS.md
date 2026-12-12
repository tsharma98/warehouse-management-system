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
