# Final acceptance remediation

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

Responds to the [review of 2e0b7db](reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md), which stays unchanged. Claude Code wrote both the review and these fixes, so **they need independent revalidation** and are not accepted here.

| Commit | Content |
|---|---|
| `87df754` | Review report only |
| `328bd7b` | FA-01 to FA-05, FA-07, FA-08 |
| `351ceaa` | FA-06, FA-10, FA-11 |
| `bb2dd36` | Production image, smoke test, image rehearsal |

No migration, dependency, inventory primitive, catalog contract or business policy changed. `git diff 2e0b7db..bb2dd36` is empty for `modules/inventory`, `modules/catalog`, `migrations` and the catalog and inventory contracts.

## Findings

| ID | Severity | Fix | Regression evidence |
|---|---|---|---|
| FA-01 | High | A loss now completes the cancellation of an affected order when nothing remains to recover. Orders with an open exception are skipped, so D-036 stays blocked. `adjustments.commands.ts` | `final-acceptance.int` FA-01 ×4, including D-036 |
| FA-02 | High | Pending commands carry the outcome. Held work shows "Not recorded: …" to workers and "not done" to managers | E2E "a held pick is never shown as recorded…" |
| FA-03 | High | The report form stays available for started tasks on a held order | Same E2E test |
| FA-04 | Medium | A manager can cancel an unstarted pack, stage, dispatch or recovery task. Picks are still refused, because their backing belongs to the order. `task.commands.ts` | FA-04 ×2; E2E "a manager withdraws a misdirected recovery task…" |
| FA-05 | Medium | `GET /audit`, manager-only, read-only, paginated and filterable, with an Audit trail page | FA-05; E2E (worker gets 403) |
| FA-06 | Medium | `pnpm demo`, `pnpm demo:walkthrough` and [DEMO.md](DEMO.md) | Walkthrough passed; reset refused for a non-demo name and a remote host |
| FA-07 | Medium | Live overview, recommendations first and with readable evidence, all task types listed with order links, correct labels | `planning.int` evidence assertion updated; E2E; screenshots |
| FA-08 | Low | Revalidation keeps the hold, and returns `HELD`, while an order exception is open. `orders.service.ts` | FA-08 |
| FA-09 | Low | **Not fixed.** Performance targets are P1 (NFR-007), and the check lives in an accepted migration | Known limitation |

Found after the review was committed:

| ID | Severity | Problem and fix | Evidence |
|---|---|---|---|
| FA-10 | Medium | The recovery form preselected "Restricted" and did not show which condition the manager had directed, so a correct worker could be refused without knowing why. The task now carries `recoveryCondition`; the form shows it, preselects nothing and asks for expiry only when the product tracks it | Existing recovery E2E tests; screenshot |
| FA-11 | Medium | If a command finished while a page was still loading its list, the older answer stayed on screen: "Saved." without the new order. The app now cancels the stale request before refreshing. `lib/refresh.ts` | `refresh.test.ts` fails without the fix; one E2E failure before it, none in four full runs after it |

## What to revalidate first
In order of risk, for a reviewer with little time:

1. **FA-01** (about 8 lines in `adjustments.commands.ts`). Can a loss ever finalize an order that still has custody, active work or an open exception?
2. **FA-04** (one condition in `task.commands.ts`). Are claims released correctly, and is the order still able to continue?
3. **FA-08** in `orders.service.ts`, and the outcome change from `APPLIED` to `HELD`.
4. **FA-02 and FA-11** (`pending-command.ts`, `refresh.ts`): every command in the web app passes through them.
5. **FA-05**: the warehouse filter and role check in `audit.routes.ts`.
6. Claude's part of INBOUND, which the review could not cover independently.

Commands: `pnpm test:integration`, then `pnpm build && pnpm test:e2e`.
