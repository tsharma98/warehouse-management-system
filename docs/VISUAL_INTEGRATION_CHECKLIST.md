# Visual WMS: integration checklist

For the person who brings `claude/visual-wms` into the release, and for the independent reviewer. Written by the author of the change, 2026-12-15. Background: [handoff](VISUAL_HANDOFF.md), [quality report](VISUAL_QA_REPORT.md).

## 1. Before anything else

- [ ] The owner has decided on PR #8. The owner reports that Codex gave the functional release candidate a **FAIL**. That investigation was interrupted, and this branch was not used to examine it.
- [ ] The owner has approved FR-030 (floor plan) and D-039 (visual direction).
- [ ] An independent reviewer has reviewed `83e495c` (section 6).
- [ ] The owner has decided which findings of the quality report must be fixed first.

## 2. What changes

Base `09b7aed`, last application commit `83e495c`: 48 files, +2,610 and −211 lines, all in `apps/web` and `tests/e2e`. Later commits change only `docs`.

| Area (`apps/web/src`) | New | Changed |
|---|---|---|
| `features/floor-plan/` | `FloorPlan`, `FloorPlanPage`, `LocationDrawer`, `LocationTable`, `data`, `layout`, `load`, `marks`, `plan.test` | — |
| `features/overview/` | `AttentionList`, `attention`, `attention.test` | `OverviewPage` |
| `features/inventory/` | `ZoneDistribution` | `InventoryPage`, `StockBreakdown`, `data` |
| `features/orders/` | `OrderProgress`, `accounting`, `accounting.test` | `OrderPage` |
| `features/inbound/` | `WhereReceived`, `received`, `received.test` | `InboundOrderPage` (2 lines) |
| `features/tasks/` | `PeopleLoad`, `refused-scan`, `refused-scan.test` | **`TaskWork`**, `TasksPage` (2 lines) |
| `features/planning/` | `WorkHours`, `WorkHours.test`, `data` | `PlanningPage` |
| Shared | `components/toggle-group`, `lib/read-all`, `lib/read-all.test` | `components/icons`, `components/meter`, `components/stat`, `components/ui/table`, `index.css`, `layouts/ManagerShell`, `layouts/navigation`, `layouts/navigation.test` |
| `tests/e2e` | `visual.spec` | `auth.spec`, `product-ux.spec` (one line each) |

**Unchanged:** API, database, migrations, contracts, dependencies, lockfile, infrastructure, and the files that send or retry commands.

## 3. Conflicts

On 2026-12-15 a trial merge (`git merge-tree`, nothing written) with `origin/claude/release-integration` (`09b7aed`) and with `origin/main` (`669eac3`) had **no conflict**. This changes as soon as the release branch moves.

| File | Why it may conflict | How to resolve |
|---|---|---|
| `features/tasks/TaskWork.tsx` | Highest risk: worker commands and recovery | Take the release version of all command logic. Then put the messages into `CommandResult` again. Read the result line by line |
| `features/orders/OrderPage.tsx` | A fix of VQ-03 changes the same lines as the progress view | Keep both |
| `features/overview/OverviewPage.tsx` | Largely rewritten | Keep this branch, then repeat the release fix in it |
| `features/inventory/InventoryPage.tsx`, `features/planning/PlanningPage.tsx` | Changed in several places | Keep both |
| `docs/PROGRESS.md`, `docs/TEST_PLAN.md`, `docs/AI_JOURNAL.md` | Both branches add entries | Keep both; check the journal numbers |

## 4. Data the screens need

Existing endpoints only, all under `/api/v1/warehouses/:id`. A change in one of them can break the view beside it.

| View | Reads |
|---|---|
| Floor plan | `zones`, `locations` (load, limits, aisle, rack, level), `tasks?status=ACTIVE`, `exceptions?status=OPEN`, `inventory/balances` (by product, place or condition), `skus` |
| Control tower | The above, `orders` (by stage and hold), `inbound-orders?state=OPEN`, `inventory/summary`, `planning/report` |
| Cancelled order | `orders/:id/outbound`, `inventory/movements` (by product and type), `audit` |
| Delivery | `inbound-orders/:id` |
| People | Active tasks and the list of assignees |

- Complete lists are read in steps of 200, up to 2,000 entries, and the view says when more exist. Zones, products and the order page's locations are read once, up to 200.
- All these reads require the manager role on the server. The worker interface reads nothing new.

## 5. Regression on the merged commit

- [ ] `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build`
- [ ] Unit tests: at least 241 pass
- [ ] Integration tests on real PostgreSQL: at least 335 pass
- [ ] Browser tests on a new database: at least 59 pass, including `pending-recovery`, `held-recovery`, `outbound-recovery` and `visual`
- [ ] `pnpm demo`, `pnpm demo:walkthrough`, then the [walkthrough](VISUAL_DEMO.md) by hand
- [ ] `git diff --stat <release> HEAD -- apps/api packages infra pnpm-lock.yaml` is empty
- [ ] CI passes on the pushed commit

The numbers come from `83e495c`. A release fix may add tests; fewer tests need an explanation.

## 6. Independent visual review

The reviewer must not be the author. Work through the nine points in [VISUAL_HANDOFF §7](VISUAL_HANDOFF.md#7-checklist-for-the-independent-review), and in addition:

- [ ] Compare at least ten figures with the older screens or the database, without using the author's script.
- [ ] Confirm or reject VQ-01 to VQ-05, and their severity.
- [ ] Look at the screens with more than 200 locations.
- [ ] Try a second browser and a screen reader. The author did neither.
- [ ] Record accept or reject in `docs/reviews`, with the commit.

## 7. Known limits at integration

- VQ-01 to VQ-03: not suitable for more than about 200 locations.
- VQ-04: picked goods in a delivery are shown as waiting for putaway. The server refuses the action.
- Others: [handoff §4](VISUAL_HANDOFF.md#4-known-limits).

## 8. Going back

The change has no migration and stores no new data on the server. Reverting the merge commit brings back the old screens.
