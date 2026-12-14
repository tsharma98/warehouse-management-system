# Engineering recommendations — convergence handoff

**Current scope: documentation only on `codex/ux-review`.** The owner's 2026-12-15 release convergence instruction defers backend cleanup until accepted, consolidated main. It authorizes publication of the existing UX review branch, no additional development branches, no force-push or branch deletion, and no merge into main without owner approval. See [Codex release handoff](RELEASE_CONVERGENCE_CODEX.md).

## Preserved earlier checkpoint

Before the convergence update, the earlier conditional assignment produced local `codex/engineering-standards` commit **`7dc4a2af761d399ea959f6586f2b016ae1b1ad8f`** from **`b3b011900184375a757f6065f53fda858cd608cd`**. Its temporary worktree was removed after committing. Its branch and exact commit are retained; they are not published, deleted, merged or rewritten by this update.

The useful documentation is adapted here as recommendations:

- [Engineering standards and proposed cleanup sequence](ENGINEERING_STANDARDS.md).
- [Backend refactor review checklist](BACKEND_REFACTOR_REVIEW_CHECKLIST.md).
- [Seven prioritized conditional regression gates](BACKEND_REGRESSION_GAPS.md).

Formatter configuration, package/lockfile changes, scripts and application commits are **not** imported from that checkpoint. The UX branch gains no Prettier dependency or active formatting command. The old D-039 proposal is preserved [verbatim as evidence](reviews/evidence/engineering-standards/D039_AT_7dc4a2a.txt), not added to current decisions or treated as accepted policy. The earlier engineering assessment remains available with `git show b3b0119:docs/reviews/FINAL_ENGINEERING_QUALITY_CODEX.md`.

## Historical validation — not a new UX or release result

All following results belong to the earlier b3b0119-based tooling checkpoint. They are not claimed for this branch's different application tree or Claude's consolidated candidate. Raw evidence is copied unchanged from `7dc4a2a`; the [original handoff](reviews/evidence/engineering-standards/HANDOFF_AT_7dc4a2a.md) is a historical snapshot. Its former branch-resume/push restrictions are superseded by the owner's current convergence instruction; do not follow it to restart backend work tonight.

| Historical execution | Actual result | Preserved evidence |
|---|---|---|
| Frozen offline install, bounded format/check | Pass; evaluated pinned Prettier 3.10.3 | [Install](reviews/evidence/engineering-standards/install.txt), [format](reviews/evidence/engineering-standards/format.txt), [check](reviews/evidence/engineering-standards/format-check.txt) |
| Lint, typecheck, build | Pass; existing bundle warning | [Lint](reviews/evidence/engineering-standards/lint.txt), [types](reviews/evidence/engineering-standards/typecheck.txt), [build](reviews/evidence/engineering-standards/build.txt) |
| Unit | **178 passed**: 61 contracts, 81 API, 36 web | [Unit](reviews/evidence/engineering-standards/unit.txt) |
| Initial integration | **304 passed, 30 skipped, one fixture setup failure**: required demo-safety URLs were omitted | [Initial](reviews/evidence/engineering-standards/integration-initial.txt) |
| Full integration after configuring fresh owned fixtures | **334 passed**, 22 files, 172.97 s | [Integration](reviews/evidence/engineering-standards/integration.txt) |
| Production browser | **23 passed** | [Browser](reviews/evidence/engineering-standards/browser.txt) |
| Five in-memory formatted samples through ESLint | Stable formatting; zero lint errors/warnings; no production source writes | [Compatibility](reviews/evidence/engineering-standards/compatibility.txt) |
| Normal BigInt formatting/syntax | Pass; exact literals preserved | [BigInt](reviews/evidence/engineering-standards/bigint.txt) |
| Optional `--debug-check` | **Failed** on BigInt AST serialization; isolated 3.9.9 comparison failed identically | [Failure](reviews/evidence/engineering-standards/debug-check-failure.txt), [comparison](reviews/evidence/engineering-standards/debug-comparison-3.9.9.txt) |

That validation used a new disposable container on ports 55509/33509 and fresh test/E2E/isolation/sentinel databases. The container, volume and ignored environment file were removed. No existing demo was reused. Historical failures remain visible; tests were not weakened or skipped to obtain the final pass.

## Next milestone boundary

After release acceptance, start any approved backend cleanup from the accepted consolidated main commit, take a fresh validation baseline, and use the scoped sequence/checklist. Prioritize real repository rollback after downstream failure, required projection-field validation, entity type/version/clock parity and task-kind/reference mapping. Preserve transaction ownership, generated SQL semantics, exact types, warehouse authorization, idempotency, locks, audit and inventory invariants.

This document opens no backend implementation assignment and changes no accepted architecture or warehouse policy. Current release work remains consolidated candidate completion, verification of existing PR incorporation, independent revalidation of the final UX corrections, and owner-controlled main acceptance.
