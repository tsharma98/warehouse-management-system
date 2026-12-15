# REVIEW-REP-01 — independent replenishment review

**Reviewer:** Codex (did not implement replenishment). **Date:** 2026-12-16.
**Candidate:** `claude/replenishment` `d1144a0de1dfba286891d522f1542240e5583624`, pinned in a separate `codex/review-rep-01` worktree. Baseline `f4fbd7dbb1d1a894cc460689d0a01ddf5e29d854`.

**Verdict: CHANGES REQUIRED.** Existing regressions pass, but independent probes reproduce one High and three Medium findings. No production code was edited. This is not an integration, deployment, approval of D-050–D-054 or revalidation of unrelated assessment limitations (including RV-02).

## Findings

### REP-R01 — High: physical capacity can permanently block the waiting-order queue

**References:** `apps/api/src/modules/replenishment/replenishment.execution.ts:134` and `:142`; `replenishment.planner.ts:198` and `:209`.

The maximum used to skip impossible waiting orders is the sum of policy maxima. It ignores stricter configured unit/weight limits. The planner itself correctly respects those physical limits. Capacity edits below a policy maximum are supported by the implementation and its existing test.

**Reproduced through production commands, separately for units and weight:** policy max 50; lower an empty face's unit capacity to 30, or its weight capacity to 30 units of the product. Reserve attempts for an older 40-unit order and a later 10-unit order are held. Planning creates 30 units of replenishment; the worker confirms all 30. Both orders stay OPEN: 40 is not skipped because it is below the nominal max 50, but cannot fit in the actual capacity 30; FIFO stops before the feasible 10-unit order. The face is full, planning says NO_ROOM, no pick exists to free space, and `exceedsPickFaceCapacity` remains false. All 200 physical units remain conserved.

This is distinct from the documented limitation for an order above the sum of policy maxima: that case is flagged and skipped. Here a supported capacity configuration defeats both protections.

**Recommended correction:** use one shared feasible configured maximum (policy, unit and known weight limits) for oversized-order detection and the queue's impossible-order exception. Keep temporary occupancy/blocked states separate from permanent configured capacity; preserve FIFO among orders that can fit. Add both unit- and weight-limited queue regressions.

### REP-R02 — Medium: source-role edits invalidate active replenishment work without stopping execution

**References:** `apps/api/src/modules/replenishment/replenishment.config.ts:59`; `replenishment.execution.ts:28` and `:164`; declared invariant `apps/api/tests/helpers/replenishment.ts:120` (the active reserve-to-face invariant).

Clearing a pick-face role checks enabled policies and active incoming work. Promoting a reserve location to pick-face status does not check active outgoing replenishment tasks.

**Reproduced:** plan an OPEN task from R-1 to P-1, then mark R-1 as a pick face through the public command. It returns 200 and violates the branch's own active-task invariant (source must be reserve storage). The provider still returns null, task start returns 200, and a scanned partial confirmation returns 200. Stock is conserved, but the system now executes work whose source role no longer satisfies its declared contract. The assignment adapter does not repair this mismatch.

**Recommended correction:** protect source-role transitions while outgoing OPEN/IN_PROGRESS/EXCEPTION replenishment claims exist, and align source validation/provider checks with the declared role contract. If grandfathering such tasks is intentional, the proposed decision and invariant must instead explicitly describe that exception; do not silently change the contract.

### REP-R03 — Medium: an unavailable empty face prevents disabling its policy

**References:** `apps/api/src/modules/replenishment/replenishment.config.ts:188` (unconditional `validatePolicy`) and `:114` (active-location requirement).

**Reproduced:** create an enabled policy on an empty pick face, deactivate the empty location through the catalog (200), then disable the policy with the correct version and unchanged thresholds. The disable request returns 409 LOCATION_UNAVAILABLE. The SKU remains under dedicated allocation because the policy is still enabled. A manager must reactivate the unavailable face or switch the whole warehouse to DIRECT before normal per-policy control is restored.

This is a recovery/control consequence of validating disabled policies exactly like enabled ones. The review recommends a product/design correction rather than claiming D-051 already specifies a separate disable path.

**Recommended correction:** retain identity, version, authorization and audit checks when disabling, but permit disabling an unusable policy without requiring its SKU/location to become usable. Apply full planning validation when creating/enabling a policy. Add inactive-face and inactive-SKU recovery cases.

### REP-R04 — Medium: a failed replenishment need is described as covered

**Reference:** `apps/web/src/features/replenishment/ReplenishmentPage.tsx:62`.

The command result banner chooses its message solely from `createdTaskIds.length`. Every zero-task result says every pick face is covered or has work on the way, including genuine SHORTAGE/BLOCKED/NO_ROOM results.

**Reproduced in Chromium on fresh isolated data:** empty face, min 5/max 20, no reserve stock. The API returns SHORTAGE, planned 0, shortage 20; clicking Create planned work displays “Nothing to create: every pick face is covered or already has work on the way.” The detailed plan below shows the contrary shortage. [Screenshot](evidence/review-rep-01/shortage-banner.png).

**Recommended correction:** derive the result notice from plan statuses/remaining needs, distinguishing covered needs from shortages, blocked work and unavailable capacity. No page redesign is necessary.

## Coverage and preserved limits

- Production configuration validates warehouse scope, role, version, thresholds, capabilities, homogeneous storage and configured unit/weight maxima. Existing tests pass.
- Replenishment creation uses existing independent source claims and destination claims; confirmation uses paired `moveStock` and existing progress/audit mechanisms. Source and capacity contention, exact replay, scans, partial confirmation and authorization have existing passing tests. The review found no stock creation/loss in exercised paths.
- DIRECT allocation remains unchanged for DIRECT warehouses and SKUs without enabled policies. An additional review control switched back to DIRECT with an existing task, completed that task, and reserved from combined storage without creating new replenishment; it passed.
- The provider wrapper matches AUTO's structural interface and shares the command/snapshot manager. It should be registered on the single assignment engine instance. REP-R02 remains a semantic eligibility concern after registration. This standalone branch does not claim integrated automatic assignment.
- A second passing control confirms that an expired-source OPEN task retains its claims and is still counted as incoming, producing NOT_NEEDED. Explicit cancellation releases those claims and allows replanning from a fresh source. Operators must reconcile/cancel unusable incoming work; it is not automatically replaced.
- Preserve the documented oversized-line limitation, existing commitments across strategy switches, explicit manager release, proposed D-050–D-054 status and all assessment limitations. Do not reopen RV-02, FA-09, hosted data or unrelated visual investigations here.

## Actual executions

Only the separate review container/volume and synthetic fixtures were used: Docker project `wms-review-rep-01`, PostgreSQL 17.12 on 55531; separate `_test` and `_e2e` databases; browser port 3161. Fresh local-only credentials were generated in ignored `.env`.

| Check | Actual result |
|---|---|
| Frozen install, Node 24.24.0 / pnpm 10.34.10 | Passed |
| Candidate lint, typecheck, production build | Passed; existing large-chunk warning remains |
| Candidate unit suites | **332 passed**: 61 contracts, 86 API, 185 web |
| Candidate full PostgreSQL suites | **370 passed**, 26 files, 277.52 s |
| Candidate full Chromium suite | **78 passed**, 3.5 min, fresh review E2E database |
| Review-probe typecheck | Passed, including both added test files |
| Independent API probes | **4 failed / 2 passed**: two R01 variants, R02 and R03 fail desired-behavior assertions; direct-mode and expired-incoming controls pass |
| Independent browser probe | **1 failed** desired-behavior assertion, reproducing R04 |

Review-only test files: `apps/api/tests/integration/review-rep-01.int.test.ts`, `tests/e2e/review-rep-01.spec.ts`. Raw results: [API probes](evidence/review-rep-01/api-probes.txt), [browser probe](evidence/review-rep-01/browser-probe.txt). Failures are reproducible findings, not remediated checks. The E2E schema was reset only after the full suite finished, for the isolated shortage probe. No production source change or implementation-branch mutation. The review container, generated database volume and network were removed after evidence capture; the review worktree and reproduction files were retained.

## Combined candidate

The owner also requested independent validation of the combined demonstration after Claude publishes `feature/operational-automation`. At the initial remote checks there was no published ref; local merge `4a52e59` was not treated as a released candidate. This review did not perform integration. Combined workflow results will be recorded against its exact published SHA when available; standalone passing results do not establish integrated acceptance.

Publication note (INT-02): original raw .log evidence was copied byte-for-byte to .txt because repository ignore rules exclude .log files. Review findings and recorded results are unchanged.
