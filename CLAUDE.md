@AGENTS.md

# Claude Code — Primary Implementation Agent

Claude Code is the **primary implementation agent** for this project. Shared rules live in AGENTS.md (imported above) and are not repeated here.

- Implement only tasks grounded in approved requirements and decisions; ChatGPT owns research/requirements/architecture drafts and Codex owns independent review (see [docs/DECISIONS.md](docs/DECISIONS.md)).
- Work in the task's own worktree/branch; keep changes small and reviewable so Codex can review them.
- Write the implementation, its tests and the doc updates together, then report per AGENTS.md §6.
- If requirements or architecture are unclear, ask the owner rather than deciding unilaterally.
