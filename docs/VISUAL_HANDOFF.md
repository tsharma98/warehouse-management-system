# Visual WMS: handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. Codex later reviewed `c226022` independently: PASS WITH LIMITATIONS ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)). The text below is kept as written.

For the owner and the independent reviewer. Written by the author of the change, Claude Code, 2026-12-15. **Not yet reviewed by anyone else.**

**Start here:** [quality report](VISUAL_QA_REPORT.md) (what is good, what is not) · [walkthrough](VISUAL_DEMO.md) (12 minutes, with screenshots) · [integration checklist](VISUAL_INTEGRATION_CHECKLIST.md)

> **Current state:** the code to review is now **`c226022`**. It corrects VQ-01 to VQ-05 ([what changed](VISUAL_QA_REPORT.md#corrections-after-this-report)). Sections 1 to 6 describe `83e495c`, except where marked. Status, blockers and integration: [final delivery](FINAL_DELIVERY.md).

- **Branch:** `claude/visual-wms`, from `09b7aed`. Code to review: everything under `apps/web` and `tests/e2e` since `09b7aed`, and two added API tests.
- **Not touched:** API, database, contracts, dependencies, the release branch, PR #8. There is no pull request for this branch.
- **Design rules and findings (V-01 to V-16):** [VISUAL_DESIGN_SPEC](VISUAL_DESIGN_SPEC.md).

## 1. What is new

| Area | Result | Screenshot |
|---|---|---|
| Control tower | Floor plan beside one ranked list of what waits for a manager. Stock, deliveries, orders, work and planned hours below it | [desktop](design/evidence/after-control-tower.jpg), [phone](design/evidence/after-control-tower-phone.jpg), [before](design/evidence/before-overview.jpg) |
| Floor plan, `/manager/floor-plan` | Zones and locations drawn from the configured data. Four views: utilization, held stock, active work, one product. Opens a zone, or a location with its limits, stock, problems and work. Also as a table | [plan](design/evidence/after-floor-plan.jpg), [location](design/evidence/after-floor-plan-location.jpg), [product](design/evidence/after-floor-plan-product.jpg), [table](design/evidence/after-floor-plan-table.jpg), [phone](design/evidence/after-floor-plan-phone.jpg) |
| Inventory | What stock can be used for, where it is by zone, places without room, stock that expires soon. "Where is it?" opens the plan for a product. The table stays | [desktop](design/evidence/after-inventory.jpg), [phone](design/evidence/after-inventory-phone.jpg) |
| Order | Units picked, reserved and without stock, and the order's history | [picking](design/evidence/after-order-picking.jpg) |
| Cancelled order | No step line. Every picked unit is returned, lost or still with the order, and the page lists what is missing before the order can close | [cancelling](design/evidence/after-order-cancelling.jpg), [before](design/evidence/before-order-cancelling.jpg) |
| Delivery | Where the received units are now | [delivery](design/evidence/after-delivery.jpg) |
| Tasks, planning | Tasks per person. Recorded hours are solid, forecast hours hatched | [tasks](design/evidence/after-tasks.jpg), [planning](design/evidence/after-planning.jpg) |
| Worker | The result of *Confirm* is on the screen, directly above the form. A refused scan is marked at its field (V-15) | [refused](design/evidence/after-worker-refused.jpg), [no answer](design/evidence/after-worker-pending.jpg), [recorded](design/evidence/after-worker-recorded.jpg), [before](design/evidence/before-worker-refused.jpg) |

Screenshots show the running application with scripted demo data.

## 2. Where to look in the code

| Part | Files in `apps/web/src` |
|---|---|
| Floor plan | `features/floor-plan/`: `layout.ts` (arrangement), `load.ts` (tighter limit), `marks.ts` (tasks and exceptions per place), `FloorPlan.tsx`, `LocationDrawer.tsx`, `LocationTable.tsx` |
| Control tower | `features/overview/attention.ts` (ranking, one entry per problem), `AttentionList.tsx`, `OverviewPage.tsx` |
| Inventory | `features/inventory/ZoneDistribution.tsx`, `StockBreakdown.tsx`, `InventoryPage.tsx` |
| Workflows | `features/orders/accounting.ts`, `OrderProgress.tsx`; `features/inbound/received.ts`, `WhereReceived.tsx`; `features/tasks/PeopleLoad.tsx`; `features/planning/WorkHours.tsx` |
| Worker | `features/tasks/TaskWork.tsx` (`CommandResult`), `refused-scan.ts` |
| Shared | `lib/read-all.ts` (reads lists of more than 200 entries), `components/toggle-group.tsx`, `components/meter.tsx`, `index.css` |

**Command safety.** The files that send, save, retry or discard a command are unchanged: `lib/pending-command.ts`, `lib/command.ts`, `useOrderCommand.ts`, `useCustodyCommand.ts`, `useAdjustmentCommand.ts`, and everything in `features/outbound`. **Since `c226022`,** `FulfilmentPanel.tsx` and `RecoveryTools.tsx` there get their locations from the new `setup/LocationSelect.tsx`; `useOrderCommand.ts` and the requests are unchanged. In `TaskWork.tsx` the existing messages moved into one component that shows them, scrolls and sets the focus. The new views contain no button that changes stock.

## 3. Results

The author ran these checks. Details and failed runs: [TEST_PLAN](TEST_PLAN.md) §8, VISUAL-WMS.

| Check | Result |
|---|---|
| Lint, type check, build | Pass |
| Unit tests | 241 passed (61 contracts, 82 API, 98 web) |
| Integration tests, real PostgreSQL | 335 passed |
| Browser tests, new database | 59 passed: the 51 of the release candidate and 8 new ones |
| Text contrast on 11 manager screens at 2 sizes and the worker task | All text at least 4.5:1 (large text 3:1) |
| Sideways scrolling at 390, 768, 1024 and 1440 px | None |

Two existing tests changed: one expects the new heading "Control tower", one also opens the floor plan. No test was weakened.

## 4. Known limits

- **Scope:** the owner approved FR-030 (2D floor plan) and the visual direction (D-040, first proposed here as "D-039") on 2026-12-15.
- **Independent visual review:** Codex reviewed `c226022` independently: visual verdict **PASS WITH LIMITATIONS** ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)), VQ-01 to VQ-05 passed, FVA-01 to FVA-03 open. FVA-01 is insufficient tile-border contrast on the floor plan, FVA-02 is ambiguous zone capacity numerator labels, and FVA-03 is usability limits of a large floor plan.
- **The plan is a schematic.** It is sorted by zone, aisle and rack. Distances and sizes are not real, and it says so.
- **Large warehouses:** the plan reads at most 2,000 entries per list and says when more exist. VQ-01 to VQ-03 are corrected in `c226022`.
- **Packing and dispatch tasks have no recorded place.** The plan counts them in a note. Showing them needs an API change.
- **Replenishment** is not shown, because the system does not calculate it (FR-007, P1). The control tower shows shortage instead.
- **Data is as old as the last read.** Views refresh after a command in the same browser, when the window gets the focus, or with *Refresh*. They do not update by themselves while someone else works.
- **A refused location** is marked only if one field holds the refused code. The API does not say whether it was the source or the destination. With the same code in both fields, only the message appears. The packing and dispatch form shows the message without marking a field.
- **Not tested:** screen readers, browsers other than Chromium, scanner hardware, load.
- **Picked goods in a delivery** (VQ-04): corrected in `c226022`.

## 5. Left out

Optional tasks from the plan, not started: audit trail with one line per event (V-03), planning in tabs (V-04), zones screen with load (V-08), age of exceptions (V-11).

## 6. Owner decisions

1. **FR-030 and D-039 (now D-040):** approved by the owner on 2026-12-15.
2. **V-15:** the release candidate still has the worker messages outside the visible screen. The fix exists only here. It can be taken over alone: the changes to `TaskWork.tsx`, and `refused-scan.ts` with its test.
3. **Integration:** only after PR #8 and an independent review of this branch.
4. **Quality findings:** decided. The owner assigned VQ-01 to VQ-05 on this branch.

## 7. Checklist for the independent review

1. `git diff --stat 09b7aed HEAD -- apps/api/src apps/api/migrations packages infra pnpm-lock.yaml` is empty, and so is the diff of the command files named in section 2. Outside these, only two API test files changed.
2. Read the diff of `TaskWork.tsx`. Confirm that no call to `run`, `retry`, `check` or `discard` was added, removed or moved to another condition.
3. `pending-recovery`, `held-recovery` and `outbound-recovery` have no changes and pass.
4. Floor plan: compare some tiles with the Locations screen. Include a place with a tighter weight limit, one with unknown weight and one that is blocked.
5. Control tower: one problem, one entry. Open a group and count its entries. Try the packing and staging lists with more than 200 locations, and a delivery with picked goods. With a failed request, the list must say that it is incomplete.
6. Cancelled order: picked = returned + lost + still with the order. If the sum does not fit, the page must show only what is still with the order.
7. Use the floor plan with the keyboard only. Escape must return to the same tile.
8. Worker at 360 and 390 px: refuse a scan, lose an answer, reload, retry, meet a hold. The result must be visible each time.
9. Sign in as a worker and open `/manager/floor-plan`. It must not open.

## 8. Integration

Follow the [integration checklist](VISUAL_INTEGRATION_CHECKLIST.md): decisions, changed files, conflicts, data, regression and review.

To try it: follow the [README](../README.md) on this branch, sign in as the manager and open *Floor plan*.
