# INV-CORE — Inventory engine and master data

Execute INV-CORE on the current isolated `claude/inv-core` branch, based on merged main.

## Context

FOUNDATION-002 is accepted and merged through PR #2.

Reviewed candidate: `93893a7fea319c7d663e0c6114d04a6d989f434a`.

Codex verdict: PASS.
Independent results: 71 unit tests, 102 integration/adversarial tests, migration rollback and re-upgrade, lint, typecheck and build passed. No material findings. Both CI checks passed.

D-033 is accepted.

Preserved review evidence:
`/private/tmp/wms-kernel-validation-93893a7/`

Incorporate concise review evidence into project documentation.

Central Command execution directive 003 authorizes bounded operational milestones, autonomous routine implementation decisions and risk-based validation.

## Scope

Read AGENTS.md, CLAUDE.md and relevant sections of IMPLEMENTATION_PLAN.md, ARCHITECTURE.md, REQUIREMENTS.md, DECISIONS.md and TEST_PLAN.md.

Implement the approved INV-CORE slice, particularly AT-04, AT-24 and applicable inventory invariants.

Deliver:

- Approved warehouse, zone, location and SKU master data.
- Storage compatibility, capacity, weight and spatial configuration required by P0 workflows.
- Immutable receipt layers.
- Inventory balances and append-only movement ledger.
- Commitment and capacity claim persistence.
- Transactional inventory primitives needed by INBOUND, RESERVE-ADJUST, OUTBOUND and RECOVERY.
- Warehouse-local expiry and stock eligibility rules.
- Null-safe uniqueness and required database constraints.
- Inventory invariant oracle.
- Authorized inventory and master-data queries.
- Usable manager interfaces for supported configuration and inventory visibility.
- Worker-facing functionality where this slice actually requires it.

Follow the exact approved inventory model and business rules. Do not invent new policies.

## Implementation rules

- All critical mutations use the accepted command kernel and warehouse-first locking.
- Handlers use transaction-scoped `ctx.manager`.
- Validate warehouse ownership of referenced entities.
- Use deferred operation foreign keys for applicable history records.
- Preserve stock conservation, traceability and sufficient audit evidence.
- No direct stock editing endpoints that bypass approved operational workflows.
- Use consistent read snapshots where multi-query inventory views require them.
- Keep implementation limited to actual P0 workflow needs.

## Contract stabilization

This milestone enables parallel INBOUND and RESERVE-ADJUST development.

Before completion, identify and document the stable:

- Inventory schema and entity relationships.
- Transactional inventory primitive interfaces.
- Shared request/response contracts.
- Commitment and capacity claim semantics.
- Extension points for workflow-specific migrations.
- Inventory invariant assertions.

Recommend non-overlapping migration identifiers and shared-module ownership for the next two agents.

Avoid speculative abstractions.

## Validation

Execute relevant unit tests, real PostgreSQL integration tests, lint, typecheck and build.

Prioritize:

- Inventory conservation.
- Invalid quantity and state rejection.
- Null-safe uniqueness.
- Capacity and weight constraints.
- Storage compatibility.
- Expiry/date eligibility.
- Concurrent inventory mutation safety.
- Ledger atomicity and traceability.
- Cross-warehouse authorization.
- Relevant manager interface functionality.

Use targeted browser tests for essential UI introduced in this slice.

Use isolated development and test database resources. Do not reset databases belonging to another worktree.

## Autonomy and stopping conditions

Make routine engineering decisions autonomously.

Escalate only material business-rule ambiguity, security risk, incompatible shared contracts or scope changes.

Do not reopen architecture or implement unrelated infrastructure.

Do not implement complete inbound, allocation or outbound workflows within INV-CORE.

Stop when the inventory primitives, master-data functionality and shared contracts are usable by subsequent operational slices and acceptance checks pass.

Update relevant project documentation concisely with actual evidence.

Do not commit or push without owner authorization.

Return:
- Implemented functionality and changed modules.
- Stable shared contracts.
- Executed test results.
- Material decisions and blockers.
- Readiness for parallel INBOUND and RESERVE-ADJUST.
- Suggested migration/module ownership.

Implement the complete milestone now.
