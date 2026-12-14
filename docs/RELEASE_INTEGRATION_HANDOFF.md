# Release integration handoff

2026-12-15 · branch `claude/release-integration` · validated code `33ef0d0`; later commits change documentation only.

**State: one complete release candidate, validated locally. It is not independently accepted yet.** Codex still has to check the corrections below. Nothing is merged to `main` or deployed.

## Owner actions, in order

1. **Open the consolidated pull request** from `claude/release-integration` to `main`, and check that CI passed on its last commit. It passed on `b69532f`; later commits change documentation only.
2. **Let Codex revalidate** (scope below).
3. **Try the demo:** `pnpm build && pnpm demo` ([guide](DEMO.md)).
4. **Merge that one pull request.** Then close #4, #5, #6 and #7 as superseded; do not merge them separately.
5. **Decide** D-037 (Dockerfile), D-038 (screen pattern, after step 2), D-036, and whether installation-only warehouse settings are enough for FR-001 ([audit](REQUIREMENTS_AUDIT.md)). The other policy questions are in [FINAL_HANDOFF](FINAL_HANDOFF.md).
6. **Deploy** with [DEPLOYMENT](DEPLOYMENT.md), after reading the [readiness audit](DEPLOYMENT_READINESS.md), or submit the local demo and say that hosting is untested.

## What it contains

Every open pull request is included: its last commit is an ancestor of this branch. Its files and test names were also compared with this branch. Two differences remain, both intended: the redesign replaced `OutboundPanel.tsx`, and two tests with a fixed victim replaced the old deadlock test.

| Source | Last commit |
|---|---|
| PR #4 `codex/reserve-adjust` | `4cd8c85` |
| PR #5 `claude/inbound` | `b19e525` |
| PR #6 `codex/plan-intel` | `2e0b7db` |
| PR #7 `claude/final-acceptance` | `45daa6e` |
| `codex/final-review` (no pull request) | `b3b0119` |
| `claude/product-ux` (no pull request) | `8d80cc0` |
| `codex/ux-review` (no pull request, documents only) | `27e99c7` |

Check: `git merge-base --is-ancestor <commit> claude/release-integration`.

## Commits made here

| Commit | Change |
|---|---|
| `162cb86` | Merges the redesign with Codex's remediation |
| `a50bc8b` | Order list: paging, status, hold and code search through the server |
| `355305c` | Demo guard: connects to the port it checked, even when `PGPORT` is set (RI-01) |
| `eb1d106` | Deadlock test: the victim is now fixed, not assumed. Production locking is unchanged |
| `1d92e65` | Corrections for Codex's UX-01 to UX-04 |
| `a1aab8e` | Review of Codex's remediation; hosting references corrected from D-016 to D-018 |
| `33ef0d0` | Merges Codex's UX review and its evidence |
| `b619d80` | This handoff, results and status updates |
| `b69532f` | Merges Codex's engineering recommendations from `27e99c7` (documents only) |
| Later commits | Submission documents: README, requirements audit, demos, case study, deployment audit, backend plan |

**Changed code:** `apps/web` (orders, inbound, exceptions, outbound, overview, audit, shared command recovery), `apps/api/scripts` (demo guard), API test helpers and browser tests. The API source, contracts, migrations and dependencies are exactly those of `b3b0119`.

**Merge conflicts:** `OverviewPage.tsx`, `outbound-recovery.spec.ts`, PROGRESS, TEST_PLAN and AI_JOURNAL. Both sides were kept. Three journal entries were renumbered because both agents had used the same numbers. Git did not report two further clashes, found by testing: screens that relied on an unpaged order list, and a test that expected an old heading.

## Review findings

| Finding | Severity | State |
|---|---|---|
| FRV-01, 02, 03: demo isolation, browser refresh, order paging (Codex) | — | Fixed by Codex. [Reviewed by Claude Code: PASS](reviews/RELEASE_INTEGRATION_REVIEW_CLAUDE.md) |
| UX-01: a lost answer could record the same goods twice ([report](reviews/PRODUCT_UX_REVIEW_CODEX.md)) | P1 | Corrected. **Codex must revalidate** |
| UX-02: order header and list ignored an unresolved command | P2 | Corrected. **Codex must revalidate** |
| UX-03: cancelled orders claimed that lost goods were returned | P2 | Corrected. **Codex must revalidate** |
| UX-04: inventory tabs not linked to their panels | P3 | Corrected. **Codex must revalidate** |
| RI-01: `PGPORT` could redirect the demo reset | Low | Fixed, unit test added |
| RI-02: a NUL character in a list search returns 500 instead of 400 | Low | **Open.** Older code, manager only, changes nothing |
| FA-09: reservation slows as order history grows | — | **Open.** Accepted limitation |

How the UX corrections work:
- **UX-01:** commands on inbound goods save their key and exact request before sending. There is one slot per manager and warehouse, because the same goods appear on the delivery and in the exception list. Until the command is settled, the manager can only retry it or check its status. This also holds after navigation, a reload and in a second tab.
- **UX-02:** header, list and fulfilment actions of an order share one slot. In the list, an unresolved order links to its own page.
- **UX-03:** the page states only that nothing was dispatched and that the order holds no stock.

## Scope for Codex

Review `git diff 8d80cc0..33ef0d0 -- apps tests`, except the parts written by Codex. Use that commit or the branch tip: `git diff 33ef0d0 origin/claude/release-integration -- . ':!docs' ':!README.md'` must be empty.

**Files, in order of risk**
1. `useCustodyCommand.ts`, `pending-command.ts`, `InboundOrderPage.tsx`, `ExceptionsPage.tsx` (UX-01).
2. `OrderPage.tsx`, `OrdersPage.tsx`, `useOrderCommand.ts` (UX-02, UX-03 and order paging).
3. `pending-recovery.spec.ts` and `order-pagination.spec.ts`: do they prove what they claim?
4. The deadlock tests in `command-kernel.int.test.ts`.

**Focused checks.** In each one, let the server commit and then drop the answer.

| Finding | Steps | Must hold |
|---|---|---|
| UX-01 | Report 5 unidentified units on a delivery. Then, in separate runs: stay on the page, go to another page and back, reload, or use a second tab that was already open | One exception with 5 units. "Report unexpected goods" is disabled. Retry sends the same key and body |
| UX-01 | Identify 2 of 5 units, then use "Check status". Remove 1 unit, reload, then retry | 2 identified, 1 removed, 2 remaining. Both are blocked on the delivery and under Exceptions |
| UX-01 | Remove 3 of 7 restricted units on the delivery, then settle it under Exceptions | 4 units remain |
| UX-01 | Report goods with an unknown item code, so the server refuses | The drawer keeps the entries and shows the reason. Nothing stays pending |
| UX-02 | Lose the answer to Release, then reload. In a second run, lose the answer to Revalidate | All other order commands are disabled until it is settled, in both directions |
| UX-02 | Lose the answer to Allocate in the order list | The row blocks Allocate and links to the order. Retry there reserves once |
| UX-03 | Cancel an order with 8 picked units. Record them as lost in one run and scan them back in another | Both orders are cancelled. Neither page claims a return |

`pnpm exec playwright test -c tests/e2e/playwright.config.ts pending-recovery` automates all of these. The reviewer should still write its own.

**Codex's original probes on this code** (2026-12-15): the two control probes pass. The seven defect probes fail, as they should after a correction. For UX-02, UX-03 and UX-04 they fail exactly where they expect the old defect. For UX-01 they stop earlier, because the drawer now closes after a lost answer. They therefore do not prove that correction by themselves; the checks above do.

## Validation of `33ef0d0`

| Check | Result |
|---|---|
| Frozen install, lint, typecheck, build | Pass |
| Unit | 210 passed |
| Integration, real PostgreSQL | 335 passed |
| Browser | 43 passed |
| Provisioning simulation | 100 checks passed |
| Production image rehearsal | Passed |
| Demo walkthrough | Passed |
| Browser login with the configured manager and worker accounts | Both reach their workspace |

Earlier failures and their causes are in [TEST_PLAN](TEST_PLAN.md) §8. Acceptance status: [matrix](P0_ACCEPTANCE_MATRIX.md).

## Limits

- **Order search covers order codes only**, and there is no combined "active" view. The redesign did both in the browser, on at most 200 orders. The API has no such filter, and no new API was in scope.
- **Recovery slots are separate** for inbound goods, orders, adjustments and each worker task. A manager who loses an answer on a delivery could still report the same goods again through a receiving task assigned to them.
- **Saved commands stay in one browser.** Another device or cleared browser data does not show them. Adjustments keep them only for the browser session.
- Setup, planning, order editing and task controls rely on versions, unique codes or task states, not on a saved command.
- The web bundle is about 670 kB (194 kB compressed); the build warns about it.
- Not tested: hosted environments, scanner hardware, screen readers, browsers other than Chromium, load.
- D-036 is open and fails closed. D-037 and D-038 are proposals.

## Backend clean-up

Postponed by the owner on 2026-12-15; not started. It begins from the merged `main`, in small steps, based on Codex's [assessment](reviews/FINAL_ENGINEERING_QUALITY_CODEX.md), [standards](ENGINEERING_STANDARDS.md), [review checklist](BACKEND_REFACTOR_REVIEW_CHECKLIST.md) and [regression gaps](BACKEND_REGRESSION_GAPS.md). The steps, risks and tests are in the [backend quality plan](BACKEND_QUALITY_PLAN.md). No formatter or refactoring is included here.

## Resuming

- Worktree `wms-release-integration`; its ignored `.env` holds local passwords.
- Database container `wms-release-integration-pg`, loopback port 55497. Demo port 33701, browser tests 33700, image rehearsal 33702.
