# FOUNDATION-001-FIX-001 — Independent review remediation

## Context

Codex has completed independent validation of FOUNDATION-001 candidate:

`522dbca7616464117efdbe724e8d7797af0e0929`

PR: https://github.com/tsharma98/warehouse-management-system/pull/1

All 93 original tests were independently reproduced. However, three additional adversarial tests failed and a managed database provisioning defect was identified.

Independent verdict: FAIL.

Owner authorization is granted to remediate all four findings on the existing `claude/foundation-001` branch.

Read the attached complete Codex review report before implementation.

## Required fixes

### F-01 — High: obsolete credential/session issuance race

- Serialize session issuance with password reset and relevant security-state changes.
- Revalidate the current user, active state and verified credential hash/version inside a short transaction after acquiring the appropriate user-row lock.
- Coordinate reset and issuance using a consistent lock protocol.
- Do not hold database locks during Argon2 computation.
- Evaluate lock ordering and deadlock risk.
- Preserve the existing authentication response and security contracts.

### F-02 — Medium: non-atomic browser-session replacement

- Make new session creation and previous-session revocation atomic.
- Do not emit a new session cookie before successful transaction commit.
- Account for response-building query failures within the transaction design.
- Verify rollback preserves the original session and leaves no orphan session.
- Preserve the existing authorization and session-replacement behavior.

### F-03 — Medium: concurrent reset timestamp violation

- Correct revocation timestamp semantics.
- Coordinate the fix with F-01.
- Preserve the database timestamp constraint.
- Ensure reset commits successfully and revokes relevant sessions under concurrent login.

### F-04 — Medium: managed database provisioning

- Provide a separate managed-host provisioning recipe compatible with non-superuser administration.
- Avoid unnecessary privileged ALTER ROLE operations.
- Verify role attributes, memberships, inherited privileges, PUBLIC privileges and required database/schema grants.
- Preserve least-privilege runtime access and append-only protections.
- Execute an isolated managed-admin PostgreSQL simulation.
- Clearly distinguish simulated validation from actual Supabase validation.
- Do not weaken security controls merely to make provisioning succeed.

## Regression tests

Locate Codex's preserved evidence and adversarial tests. Reuse their reproduction logic wherever practical.

Integrate permanent regression tests for all three authentication findings, using real PostgreSQL connections, deterministic database-lock ordering and transaction rollback assertions.

Where feasible, demonstrate that each regression test fails on the original candidate and passes after the fix.

Do not replace deterministic concurrency tests with arbitrary timing delays.

Add repeatable validation for managed-admin provisioning.

Execute:

- Frozen dependency installation if dependencies change.
- Lint.
- Typecheck.
- Production build.
- Complete unit suite.
- Complete real PostgreSQL integration suite.
- Complete Playwright E2E suite.
- New adversarial regression tests.
- Managed-admin provisioning validation.
- Git diff and secret checks.

Do not delete or mutate unrelated database resources.

## Documentation

Preserve the complete independent review in the repository's existing review/handoff structure, excluding credentials and redundant generated evidence.

Update PROGRESS.md, TEST_PLAN.md, DECISIONS.md and AI_JOURNAL.md.

Record:

- Original candidate SHA and independent FAIL verdict.
- F-01 through F-04 and their individual dispositions.
- Implementation rationale.
- Regression coverage and actual executed results.
- Remaining hosted-validation limitations.
- D-029 and D-030 remain provisional pending final validation.

Do not erase or retrospectively rewrite the original failed review.

## Scope constraints

- Do not reopen approved architecture or product scope.
- Do not implement FOUNDATION-002.
- Do not introduce unrelated refactoring or dependencies.
- Do not claim actual hosted compatibility based on simulation.
- Do not merge into main.
- Do not commit or push the remediation until owner authorization.

Return a complete remediation report containing changed files, technical fixes, original versus new test results, deviations, unresolved risks and remaining blockers.

Begin remediation now.
