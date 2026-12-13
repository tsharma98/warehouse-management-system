# FOUNDATION-002 — Transactional command kernel

Implement FOUNDATION-002 on the current isolated branch.

Approved baseline:
`c83dbcf4295367dbf48b0c3192ae029d80d2601e`

FOUNDATION-001 is merged. Both updated CI runs passed. Codex independently passed targeted revalidation against `080275df851893e266aa0da6bfdecdba467c18d8`:
- 33 unit tests
- 69 integration/adversarial tests
- 4 E2E tests
- 100 provisioning checks

Actual hosted validation remains outstanding but does not block local development.

## Scope

Read AGENTS.md, CLAUDE.md, IMPLEMENTATION_PLAN.md and relevant sections of ARCHITECTURE.md, REQUIREMENTS.md, DECISIONS.md and TEST_PLAN.md.

Implement the approved FOUNDATION-002 contracts, particularly D-023–026, architecture section 4, AT-14 and AT-16.

Deliver:

- Reusable `runCommand` transaction infrastructure.
- Warehouse-first locking under READ COMMITTED.
- Transaction-scoped database access.
- Active actor and warehouse membership revalidation.
- Idempotency using canonical validated payload, command and target.
- Atomic operation records, business mutations and audit events.
- Authorized historical replay and operation lookup.
- Clock and warehouse-local date utilities.
- Approved lock timeout, deadlock and HTTP error mapping.
- Required migrations, constraints and runtime permissions.

Preserve the distinction between committed business holds and rolled-back unexpected failures.

## Acceptance

Use real PostgreSQL tests for:

- Concurrent execution of the same idempotency key.
- Changed command, target or payload under an existing key.
- Atomic rollback.
- Historical replay after state or assignment changes.
- Unauthorized or revoked actor access.
- Warehouse locking and retryable database conflicts.
- Append-only operation and audit history.

Use minimal test-only business handlers where needed. Do not introduce fake production warehouse endpoints.

Execute lint, typecheck, build, unit and integration tests.

## Constraints

- No architecture reopening.
- No authentication hardening.
- No inventory or operational workflow implementation yet.
- Avoid speculative abstractions, unnecessary dependencies and peripheral edge-case exploration.
- Prioritize reusable correctness and rapid delivery.
- Do not modify FOUNDATION-001 behavior unnecessarily.

Update PROGRESS.md, TEST_PLAN.md and AI_JOURNAL.md with concise actual evidence, including FOUNDATION-001 acceptance and the outstanding hosted requirement.

D-029, D-030 and D-031 are accepted; D-032 remains provisional for hosted validation.

Do not commit or push without owner authorization.

Return a concise implementation report with changed modules, decisions, executed test counts, blockers and readiness for INV-CORE.

Implement now; do not stop at planning.
