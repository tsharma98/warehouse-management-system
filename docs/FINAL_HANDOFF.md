# Final handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

> **Superseded for current state and owner actions** by [FINAL_DELIVERY](FINAL_DELIVERY.md). The policy questions below are still open. The rest is the historical record of `claude/final-acceptance`.

Later local continuation: the owner acknowledged the independent review at `d31d281` and authorized only FRV-01/02/03 remediation. Consult [the remediation checkpoint and exact frontend pagination contract](FINAL_REVIEW_REMEDIATION_HANDOFF.md) before using the historical actions/results below. Independent acceptance and pagination UI integration remain pending; this continuation authorizes no push/merge/deployment.

2026-12-14 · branch `claude/final-acceptance` (local, not pushed) · final code `bb2dd36`, later commits are documentation only.

## Where things stand

| Area | State |
|---|---|
| Review of `2e0b7db` | **CHANGES REQUIRED**: 9 findings, 3 High ([report](reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md)) |
| Fixes | 8 of 9 findings fixed, plus 2 found later. FA-09 (reservation speed on long history) is a known limitation ([details](FINAL_ACCEPTANCE_REMEDIATION.md)) |
| Independent approval of the fixes | **Missing** |
| P0 acceptance | AT-01–24 pass locally ([matrix](P0_ACCEPTANCE_MATRIX.md)) |
| Tests on the final code | 158 unit, 270 integration, 21 browser, 100 provisioning-simulation checks, all passing |
| Demo | Ready: `pnpm build && pnpm demo` ([guide](DEMO.md)) |
| Deployment | Prepared and rehearsed locally. Nothing is hosted ([guide](DEPLOYMENT.md)) |

> **Do not merge PR #6 on its own.** Its head `2e0b7db` passed CI but still has the three High defects. This branch contains #4, #5 and #6 plus the fixes.

## Owner actions, in order

1. **Publish this branch** and open a pull request to `main`:
   ```sh
   git push -u origin claude/final-acceptance
   ```
   Wait for CI. If `append-only.int.test.ts` fails during setup, see the unexplained case in [TEST_PLAN](TEST_PLAN.md) §8 and keep the log.
2. **Get an independent check of the fixes** by Codex, or by you. The prompt below is kept small for limited quota.
3. **Try the demo yourself** (about ten minutes).
4. **Merge** the new pull request, then close #4, #5 and #6 as superseded.
5. **Deploy** with [DEPLOYMENT.md](DEPLOYMENT.md), run its hosted smoke test and record the result. Without hosting access, submit the local demo and say that hosting is untested.
6. **Answer the questions below.** None blocks the normal flow.
7. **Approve or reject D-037** (Dockerfile). Close D-032 after a successful hosted check.

## Questions only the owner can answer

| # | Question | Today |
|---|---|---|
| 1 | D-036: how should an order end when goods left incompletely or cannot be identified? | Stays blocked, with the stock still accounted for |
| 2 | May damaged stock leave other than as a recorded loss? | No |
| 3 | May restricted stock be inspected back to available, and by whom? | No |
| 4 | If a worker is unavailable, may a manager acknowledge a cancellation stop for them? | No, only the assigned worker can |

## Prompt for the independent reviewer

```text
In the warehouse-management-system repository, review only `git diff 2e0b7db..bb2dd36 -- apps/api/src apps/web/src/lib`
on branch claude/final-acceptance. Read docs/FINAL_ACCEPTANCE_REMEDIATION.md first and follow its order.
Try to break FA-01 (a loss completing a cancellation), FA-04 (cancelling unstarted tasks) and FA-08 (held revalidation).
D-036 must stay fail-closed. Do not edit production code. Run final-acceptance.int.test.ts and
outbound-recovery.int.test.ts. Write PASS or CHANGES REQUIRED with evidence to
docs/reviews/FINAL_ACCEPTANCE_REVALIDATION_CODEX.md.
```

## Resuming this work
- Worktree: `wms-final-acceptance`. Its ignored `.env` holds local passwords only.
- Local database: container `wms-final-acceptance-pg`, loopback port 55492, stopped after validation. Start it with `docker start wms-final-acceptance-pg`.
- No other worktree, container, database or remote branch was changed by this task.
