# Final acceptance review of candidate 2e0b7db

**Verdict: CHANGES REQUIRED.** No stock-loss, oversell, double-deduction or authorization-bypass defect was found. Three High defects must be fixed before submission: one order dead end on the server and two worker-screen defects that misreport or block physical work.

- Reviewer: Claude Code, 2026-12-14. Branch `claude/final-acceptance`.
- Reviewed commit: `2e0b7db5286addb64603f49ea3588e73db9724ad`, with no tracked file modified.
- This report was committed before any production fix and is not edited afterwards. Fixes are recorded in [FINAL_ACCEPTANCE_REMEDIATION.md](../FINAL_ACCEPTANCE_REMEDIATION.md).

## Independence

| Code | Author | Status of this review |
|---|---|---|
| RESERVE-ADJUST, OUTBOUND, RECOVERY, PLAN-INTEL, Milestone B integration | Codex | Independent |
| INBOUND | started by Claude, completed by Codex | **Not independent** for Claude's parts; Codex still has to review them |
| Foundation, command kernel, INV-CORE | Claude | Already accepted after Codex review; checked here only where later slices touch them |

The author of fixes to these findings cannot approve them. They need Codex or owner revalidation.

## Checks run on the unmodified candidate

Node 24.24.0, pnpm 10.34.10, a dedicated PostgreSQL 17.12 container on loopback port 55492 with separate databases.

| Check | Result |
|---|---|
| `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build` | pass |
| `pnpm test` | 157 passed (59 contracts, 63 API, 35 web) |
| `pnpm test:integration` | 262 passed |
| `pnpm test:e2e` (production build, Chromium) | 19 passed |
| `pnpm test:provisioning` | 100 checks passed; a simulation, not a hosted Supabase check |
| Added API probes (8) and one browser probe | results cited per finding |

## Findings

### High

**FA-01: a cancelled order never finishes if its remaining goods are written off.**
Release an 8-unit order, pick all 8, cancel, then record the 8 units as lost. The loss is applied (F→D 8) and no custody or task remains, but the order stays `CANCELLING` permanently. Cancel, reallocate and revalidate all return 409. The same happens when part is recovered and the rest is lost.
- Cause: `finalizeCancellation` runs after cancel, task confirmation and task reconciliation, but not after a loss. See `apps/api/src/modules/adjustments/adjustments.commands.ts` and `apps/api/src/modules/recovery/recovery.commands.ts`.
- Affects FR-010, FR-011, AT-11. The database invariants stay clean, so existing checks do not reveal it.
- Fix: finalize affected cancelling orders inside the loss transaction. Its open-exception check must keep blocking D-036 cases.

**FA-02: the worker and manager screens report a held command as recorded.**
When stock becomes ineligible after a pick starts, the server commits a hold (`HELD`, HTTP 200) and moves nothing. The worker sees a green "Put away 3 units to …: recorded." while the task still shows 0 done. A worker can walk away from goods that the system still places in storage.
- Cause: `apps/web/src/lib/pending-command.ts` discards `outcome`. `TaskWork.tsx` and `OutboundPanel.tsx` both show its message.
- Affects FR-008, FR-012, AT-08, NFR-005. Reproduced in Chromium at 390×844 by blocking the source location.
- Fix: carry the outcome and show a distinct "not recorded" message.

**FA-03: a started task on a held order has no way to report the problem.**
In the same state, the task screen shows only "A manager must reconcile this order". The report form is gone. The manager cannot reconcile a task that is not in `EXCEPTION`, and cannot reallocate while it is in progress, so cancelling the order is the only way out through the UI.
- Cause: the early return on `holdReason` in `TaskWork.tsx`. The API accepts the report.
- Affects FR-008, FR-012, AT-08. Reproduced in Chromium.
- Fix: keep the report form for `IN_PROGRESS` tasks on held orders.

### Medium

**FA-04: an unstarted recovery, pack, stage or dispatch task cannot be withdrawn.**
A recovery task sent to the wrong destination returns 409 on cancel, and a corrected one is refused because the stock is already claimed. ARCHITECTURE §3 allows a manager to cancel an unstarted task. For a cancelling order, the only way out is to start the wrong task, report it, acknowledge the stop and reconcile.
- Code: `apps/api/src/modules/tasks/task.commands.ts`. Affects FR-011.
- Fix: allow cancel for `OPEN` outbound tasks other than PICK, whose backing belongs to reallocation.

**FA-05: managers cannot read the audit trail.**
Events are recorded, but `GET /audit` returns 404 and there is no screen. ARCHITECTURE §4 lists the route. FR-005, FR-012 and AT-01 expect it. Only stock movements are visible.
- Fix: a manager-only, read-only, paginated list.

**FA-06: no operational demo data or demo procedure exists.**
The seed creates only a warehouse and two users. AT-20 and NFR-006 require a seeded, reproducible demo.

**FA-07: outbound work is hard to find and mislabelled.**
- Pick, stage and recovery confirmations say "Put away".
- The Tasks page describes and filters only inbound types, and never shows the sales order.
- Overview has no operational figures or exception count.
- Recommendations sit below every table on the planning page, and show record ids rather than order codes.
- Affects FR-012, FR-022, AT-20, AT-22.

### Low

**FA-08: "Revalidate" hides an active hold.** With an open package exception, `order.revalidate` clears the displayed hold reason. Execution is still refused, so the effect is a misleading display. Code: `apps/api/src/modules/orders/orders.service.ts`.

**FA-09: reservation slows as order history grows.** The deferred commitment check scans every order line in the warehouse for each changed row. A five-line reserve took 43 ms on an empty warehouse and 512 ms with 20,000 orders (60,000 lines), one run each. Correctness is unaffected and performance targets are P1 (NFR-007).

## Questions for the owner

These are policy gaps, not defects. Nothing was decided on them.

1. **D-036** is still open. Incomplete or identity-uncertain departure stays `CANCELLING`, and writing off the remaining custody does not change that (tested).
2. **Damaged stock exit.** Recovered `DAMAGED` goods can leave only as a recorded loss; controlled removal accepts only `REJECTED` and `RESTRICTED`. Is that intended?
3. **Restricted stock return.** Recovered `RESTRICTED` goods can be removed but never re-inspected to `ACCEPTED`. BP-15 mentions manager-authorized reconciliation without defining it.
4. **Unavailable worker.** A cancellation stop can be acknowledged only by the assigned worker. Should a manager be able to reassign or override?

## Reviewed without a material finding

| Area | Basis |
|---|---|
| Ledger-only stock, custody equation, no negative stock | Code and migrations read; invariant queries clean after every probe |
| Full-order reservation, FEFO/FIFO, no partial hold | Code read; existing concurrency tests pass |
| Receiving and adjustments together | Code read; existing cross-slice tests pass |
| Pick, pack, stage, single dispatch deduction, snapshot invalidation | Code read; existing lifecycle and race tests pass |
| Idempotent replay and conflicting payloads | Code read; API and browser lost-response tests pass |
| Warehouse, role and assignee checks on the server | Every later-slice route read; existing denial tests pass |
| Forecast, uplift, coverage, staffing, exact money, unknown cost | Formulas compared with BP-21–32; existing tests pass |
| Recommendations do not change data | Read-only transaction in code; existing test passes |

## Not covered

- Hosted Railway or Supabase behaviour, browsers other than Chromium, real scanner hardware, and load testing.
- An independent check of Claude's own INBOUND work.
