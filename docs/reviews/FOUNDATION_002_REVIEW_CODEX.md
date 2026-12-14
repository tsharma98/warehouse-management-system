# FOUNDATION-002 independent command-kernel validation

Verdict: PASS.
Candidate: 93893a7fea319c7d663e0c6114d04a6d989f434a (fetched source branch matches).
Baseline: c83dbcf4295367dbf48b0c3192ae029d80d2601e.
Isolated worktree /private/tmp/wms-kernel-review, branch codex/kernel-review. Isolated Docker project codexkernelreview, own volume, loopback port 55459, codex_kernel_test database. No development database mutation.

Scope: candidate diff, preserved FOUNDATION-002 handoff, AGENTS, relevant architecture section 4, requirements AT-14/16 and authorization/invariants, decisions D-031/D-033, implementation plan, test plan/progress and mutation evidence. FOUNDATION-001 full review not repeated.

## Findings and D-033
No material confirmed defect identified. PASS is for the command kernel; it is not inventory acceptance or hosted certification.
- run-command.ts locks the warehouse before mutable business observations, uses READ COMMITTED and transaction-scoped manager, rechecks active user/live session/membership, then performs historical lookup before new-command role checks.
- Replay identity includes warehouse/actor/key plus command/target/canonical validated payload. Canonicalization is appropriate for supported JSON payloads. History/result/business mutation atomicity, committed HELD behavior and conflict rollback have real DB evidence.
- operations.routes.ts scopes lookup by current warehouse and actor, requiring live authentication and active membership. Cross-actor and cross-warehouse cases pass.
- D-033: clock capture after warehouse locking and deferred operation FKs are suitable. Active-membership historical replay is consistent with architecture section 4: same active actor and warehouse access, independent of current role/assignment/state. Added tests confirm a downgraded manager can replay/lookup only their existing result, cannot execute a fresh manager command, and a role downgrade while queued is enforced under lock without any operation/audit effects.
- Deferred FK integrity is checked at commit; orphan references fail. Runtime and append-only restrictions pass. Lock timeout/deadlock cases roll back and support same-key retry.

## Actual execution
Node 24.24.0, pnpm 10.34.10 through review-only wrapper selecting Corepack.
- git fetch origin claude/foundation-002; git rev-parse confirmed exact SHA; isolated worktree created at it.
- pnpm install --frozen-lockfile: pass, unchanged lockfile, 344 packages (cache reused).
- pnpm lint, pnpm typecheck, pnpm build: all exit 0 on unmodified candidate tracked files.
- pnpm test: 71 passed (contracts14/API50/web7), zero failures.
- pnpm test:integration: 100 passed across10 files, zero failures. Includes38 kernel tests exercising concurrency, replay/conflicts, actor isolation, assignment changes, revocation while waiting, rollback/HELD, clock timing, lock timeout, actual deadlock, history/constraints/deferred FK.
- pnpm --filter @wms/api exec vitest run -c vitest.integration.config.ts tests/integration/command-kernel.int.test.ts -t Codex: two added targeted tests passed; 38 original tests skipped by filter (already passed in full suite). Only temporary test code added; restored afterward.
- pnpm exec node .review/migration.mjs: passed clean apply (both migrations), immediate no-op rerun, rollback of kernel migration (FK not deferrable), re-upgrade with pre-existing foundation warehouse data, deferred FK metadata and warehouse preservation.
- git diff --check c83dbcf HEAD and git diff --exit-code HEAD: verified separately after temporary test restoration.

The implementer mutation evidence (four caught mutations) was inspected, not independently rerun: modifying application implementation was prohibited. No browser/provisioning repetition: no concrete regression risk requiring those unrelated suites. Both candidate CI checks are owner-confirmed; not independently queried. Actual hosted validation remains separate/unverified.

## Non-blocking INV-CORE integration obligations
1. Route every critical mutation, including membership/role/config/assignment changes, through the same warehouse lock protocol. There are no production membership mutation handlers yet; direct administrative SQL is not serialized by the kernel automatically.
2. Validate DTOs, derive actor/session from authentication, use any-active-membership prechecks to permit historical replay, then enforce current role/assignment/state and same-warehouse references for new operations inside execute.
3. Use only ctx.manager for all handler reads/writes, await audit writes, no network/physical work inside the transaction. The API cannot prevent a future handler from importing a global repository.
4. Add deferred FKs for ledger/history rows referencing the operation inserted last; retain append-only grants and test commit-time FK rollback for each slice.
5. Record adequate audit and conservation evidence, preserve custody/capacity/commitment invariants, and use ctx.now/businessDate for expiry. Injected clock does not validate future inventory logic by itself.
6. Return minimal authorized historical result payloads; do not turn operations lookup into cross-actor audit access. Preserve stable key/payload through client retries and distinguish new logical attempts after HELD.
7. Future multi-query read models need the approved consistent-snapshot contract; business AT-14/16 must be demonstrated again per handler, not inferred solely from probe tests.

These are integration requirements, not defects or new architecture. No application implementation or approved documents changed. No commit, push or merge. Review-only tests and migration probe preserved alongside this report; private credentials excluded. Review resource cleanup is performed after preservation.
