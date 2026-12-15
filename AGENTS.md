# AGENTS.md — Shared Instructions for All Coding Agents

Applies to every AI agent working in this repository (Claude Code, Codex, others). Agents do not share conversation history; **this repository is the shared memory.**

## 1. Source of truth
- Repository docs outrank chat context, memory and assumptions. If chat and docs disagree, trust the docs and flag the conflict.
- Map: [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md) (why/scope) · [docs/DOMAIN.md](docs/DOMAIN.md) (warehouse knowledge) · [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) (what) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (how) · [docs/DECISIONS.md](docs/DECISIONS.md) (approved decisions) · [docs/TEST_PLAN.md](docs/TEST_PLAN.md) (verification) · [docs/PROGRESS.md](docs/PROGRESS.md) (state/next steps) · [docs/AI_JOURNAL.md](docs/AI_JOURNAL.md) (AI-usage evidence). Submitted state and every document's status: [docs/SUBMISSION.md](docs/SUBMISSION.md), [docs/INDEX.md](docs/INDEX.md).
- Only items with status **Approved**/**Accepted** are binding. Drafts, proposals, assumptions and "preferred" technologies are not.

## 2. Before implementing
1. Read PROGRESS.md, then the REQUIREMENTS, ARCHITECTURE and DECISIONS entries relevant to the task.
2. If the task depends on a requirement or decision that is missing, unapproved or contradictory: **stop and report it**. Do not fill gaps with invented business rules or architecture.
3. Do not write application code until the owning requirement and architecture decisions exist, unless the task explicitly says otherwise.

## 3. Engineering principles
- **Business correctness:** warehouse rules come from DOMAIN/REQUIREMENTS, not guesses. Mark anything uncertain as an assumption in the docs.
- **Inventory consistency:** stock changes must be explainable, never lost or created silently. Quantities must not go invalid (e.g. negative) unless a requirement explicitly allows it.
- **Transaction integrity:** each business operation is atomic; related changes commit or roll back together.
- **Concurrency:** assume simultaneous actors on the same stock, location or task. Use explicit mechanisms (locks, constraints, optimistic versioning) and test them.
- **Idempotency:** operations that may be retried (API calls, scanner submissions) must not apply twice.
- **Authorization:** enforce access server-side per role; never rely on the UI.
- **Auditability:** state-changing operations record who, what, when and why; audit data is append-only.
- Validate inputs at system boundaries. Never commit secrets, credentials or personal data (repo is public).

## 4. Simplicity
- Implement only what an approved requirement needs. No speculative features, abstractions, configurability or "future-proofing".
- Prefer the simplest design that satisfies the requirement; justify added complexity in DECISIONS.md.
- Add dependencies only when needed and record the reason.

## 5. Verification before "done"
- Run the relevant tests, type checks and linters, and confirm behaviour against the acceptance criteria in REQUIREMENTS/TEST_PLAN.
- Test concurrency, idempotency and authorization for any operation touching them, not only the happy path.
- Never claim completion, or that tests pass, without having run them. Report failures and skipped checks honestly. Record only real results in TEST_PLAN.md.

## 6. Reporting (end of every task)
Report: files changed · decisions made (and where recorded) · tests run with actual results · limitations/assumptions · blockers and open questions.

## 7. Documentation upkeep
In the same change as the work, update affected docs: PROGRESS.md (always), plus REQUIREMENTS/ARCHITECTURE/DECISIONS/TEST_PLAN/DOMAIN as relevant. Add AI_JOURNAL.md entries only for real activity — never fabricate research, results or metrics. Keep docs concise; link instead of duplicating.

## 8. Decisions
Record significant choices in DECISIONS.md with the next free ID. Do not silently change an Accepted decision; add a new one that supersedes it and flag it for the owner. Agents propose; the project owner approves.

## 9. Independent review
- The reviewer should not be the agent that implemented the change (e.g. Codex reviews Claude Code's work and vice versa).
- Reviewers check against the docs: requirement coverage, business-rule correctness, consistency/concurrency/idempotency/authz/audit, test adequacy, scope creep.
- Review findings are written down (PR comment or docs), with severity and file references, and are not self-approved by the author.

## 10. Parallel work
- One task per Git worktree and branch: `git worktree add ../wms-<task-id> -b <agent>/<task-id>`.
- Agents never share a working directory. Keep tasks scoped to distinct files/modules; coordinate shared files (especially docs) via small, frequent merges.
- Do not commit or push unless the task or owner says to. Never force-push `main`. Remove worktrees when done.
