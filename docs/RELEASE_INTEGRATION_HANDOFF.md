# Release integration handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

> **Newer state: [FINAL_DELIVERY](FINAL_DELIVERY.md).** The final candidate is `c226022` on `claude/visual-wms`, which contains this one. The owner reports that Codex's check ended in FAIL and that **RV-02 is an unresolved release blocker**.

2026-12-15 · branch `claude/release-integration` · release candidate `c4f338b`; later commits change documentation only.

**State: one complete release candidate, validated locally. It is not independently accepted yet.** A [final revalidation](reviews/FINAL_RELEASE_REVALIDATION_CLAUDE.md) of `3f55ebe` ended in FAIL with four blockers (RV-01 to RV-04). They are corrected in `c4f338b`. Codex still has to check these and the earlier corrections. Nothing is merged to `main` or deployed.

## Owner actions, in order

1. **Let Codex revalidate** `c4f338b` with the [acceptance checklist](CODEX_ACCEPTANCE_CHECKLIST.md).
2. **Give pull request #8 a description**; it is empty. Text to paste is [below](#description-for-pull-request-8).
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
| `75cd9e0` to `3f55ebe` | Submission documents: README, requirements audit, demos, case study, deployment audit, backend plan |
| `aa71c15` | Final revalidation of `3f55ebe`: FAIL |
| `c4f338b` | Corrections for RV-01 to RV-04, with regression tests |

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
| RV-01: a retry refused because the session ended deleted the saved command, so goods could be recorded twice | P1 | Corrected in `c4f338b`. **Codex must validate** |
| RV-02: a retry after another manager signed in applied the command again | P1 | Corrected in `c4f338b`. **Codex must validate** |
| RV-03: settling an old command deleted a newer one of another tab | P2 | Corrected in `c4f338b`. **Codex must validate** |
| RV-04: a lost adjustment was not known in a second tab | P2 | Corrected in `c4f338b`. **Codex must validate** |
| RV-05: a loss can be recorded on goods whose departure is unresolved | P3 | **Open.** Part of the D-036 decision |
| RV-06: changing warehouse settings with `db:seed` has side effects | P3 | **Open.** Owner decision on FR-001, see below |
| RI-01: `PGPORT` could redirect the demo reset | Low | Fixed, unit test added |
| RI-02: a NUL character in a list search returns 500 instead of 400 | Low | **Open.** Older code, manager only, changes nothing |
| FA-09: reservation slows as order history grows | — | **Open.** Accepted limitation |

How the RV corrections work:
- **RV-01:** after a lost answer, only a success, or a refusal that the server can give only after looking the key up (409), settles the command. Any other refusal keeps it. "Check status" offers Discard once the server has no record.
- **RV-02:** the browser asks who is signed in directly before it sends or looks up a saved command. If that is someone else, nothing is sent and the screen restarts for the new user.
- **RV-03:** a tab forgets only the command it settled. It does not resend one that another tab already settled.
- **RV-04:** adjustments use the same recovery as inbound goods and orders.

How the UX corrections work:
- **UX-01:** commands on inbound goods save their key and exact request before sending. There is one slot per manager and warehouse, because the same goods appear on the delivery and in the exception list. Until the command is settled, the manager can only retry it or check its status. This also holds after navigation, a reload and in a second tab.
- **UX-02:** header, list and fulfilment actions of an order share one slot. In the list, an unresolved order links to its own page.
- **UX-03:** the page states only that nothing was dispatched and that the order holds no stock.

## Scope for Codex

Start with the [acceptance checklist](CODEX_ACCEPTANCE_CHECKLIST.md), which names the candidate and covers RV-01 to RV-04. This section describes the earlier corrections, UX-01 to UX-04.

Review `git diff 8d80cc0..c4f338b -- apps tests`, except the parts written by Codex.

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

## Validation

On `c4f338b`, except where an earlier commit is named. The API code is the same in all of them.

| Check | Result |
|---|---|
| Frozen install, lint, typecheck, build | Pass |
| Unit | 212 passed |
| Integration, real PostgreSQL | 335 passed |
| Browser | 51 passed. The 8 new tests fail on the code before the correction |
| Revalidation probes | 17 passed |
| Stock recomputed from the ledger | 94 balances, no difference |
| Production image rehearsal | Passed |
| Provisioning simulation (`3f55ebe`) | 100 checks passed |
| GitHub Actions, push and pull request | Passed |
| Demo walkthrough | Passed |

Earlier failures and their causes are in [TEST_PLAN](TEST_PLAN.md) §8. Acceptance status: [matrix](P0_ACCEPTANCE_MATRIX.md).

## Limits

- **Order search covers order codes only**, and there is no combined "active" view. The redesign did both in the browser, on at most 200 orders. The API has no such filter, and no new API was in scope.
- **Recovery slots are separate** for inbound goods, orders, adjustments and each worker task. A manager who loses an answer on a delivery could still report the same goods again through a receiving task assigned to them.
- **Saved commands stay in one browser.** Another device or cleared browser data does not show them.
- **The check of who is signed in happens in the browser**, milliseconds before the command is sent. The server does not compare the expected user.
- Setup, planning, order editing and task controls rely on versions, unique codes or task states, not on a saved command.
- The web bundle is about 670 kB (194 kB compressed); the build warns about it.
- Not tested: hosted environments, scanner hardware, screen readers, browsers other than Chromium, load.
- D-036 is open and fails closed. D-037 and D-038 are proposals.

## Open owner decisions

| Decision | Question | Recommendation |
|---|---|---|
| FR-001 | May the warehouse name and time zone be set only at installation? | Accept for this submission. Then add an audited, versioned edit command. Until then do not use `db:seed` to change a running warehouse: it resets the currency to INR, ends all sessions of the seeded users, writes no audit entry, and a new code creates a second warehouse |
| D-036 | How does an incomplete or unidentified departure end? | Decide the outcome, and whether a loss may be recorded on those goods meanwhile (RV-05). The system blocks the order until then |
| D-037 | Use the root `Dockerfile` for production? | Approve as a build that is proven locally. Railway itself is untested |
| D-038 | Approve record pages, drawers and the recovery rules? | After Codex has passed `c4f338b` |

## Description for pull request #8

```markdown
One release branch with the complete warehouse workflow: setup, receiving, inspection, putaway, reservation, picking, packing, staging, dispatch, adjustments, cancellation and recovery, planning. It contains every commit of #4, #5, #6 and #7, which can be closed as superseded after this merge.

**Candidate:** `c4f338b`; later commits change documentation only.
**Tests on it:** 212 unit, 335 integration (PostgreSQL), 51 browser.
**Not accepted yet:** Codex has to validate the browser recovery corrections. See docs/CODEX_ACCEPTANCE_CHECKLIST.md.
**Open owner decisions:** FR-001, D-036, D-037, D-038. See docs/RELEASE_INTEGRATION_HANDOFF.md.
**Not tested:** hosting, scanner hardware, other browsers, load.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

## Backend clean-up

Postponed by the owner on 2026-12-15; not started. It begins from the merged `main`, in small steps, based on Codex's [assessment](reviews/FINAL_ENGINEERING_QUALITY_CODEX.md), [standards](ENGINEERING_STANDARDS.md), [review checklist](BACKEND_REFACTOR_REVIEW_CHECKLIST.md) and [regression gaps](BACKEND_REGRESSION_GAPS.md). The steps, risks and tests are in the [backend quality plan](BACKEND_QUALITY_PLAN.md). No formatter or refactoring is included here.

## Resuming

- Worktree `wms-release-integration`; its ignored `.env` holds local passwords.
- Database container `wms-release-integration-pg`, loopback port 55497. Demo port 33701, browser tests 33700, image rehearsal 33702.
