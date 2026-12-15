# Visual implementation plan

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

For the person or agent who implements [VISUAL_DESIGN_SPEC.md](VISUAL_DESIGN_SPEC.md) (called "spec" here). Branch `claude/visual-wms`, from the release candidate's documentation checkpoint. Browser code only.

## 1. Scope for December 16

| Order | Task | Class | If time runs out |
|---|---|---|---|
| 1 | VIS-01 Design foundation | Essential | Only the parts that VIS-02 and VIS-03 use |
| 2 | VIS-03 Floor plan | Essential, the owner's priority | Ship without product mode |
| 3 | VIS-02 Control tower | Essential | — |
| 4 | VIS-04 Inventory | Essential | Keep the existing table, add only "Where is it" |
| 5 | VIS-05 Workflows | Essential: order, cancellation, delivery. Optional: planning tabs, people bars | Cancellation first, because it is unclear today |
| 6 | VIS-06 Worker task | Essential: result next to *Confirm* | Nothing else |
| 7 | VIS-07 Validation | Essential | Never shortened. Drop an earlier task instead |

**Optional, after that:** audit trail as one line per event (V-03), age of exceptions (V-11), zones screen with load (V-08).

The submission does not depend on this branch. If it is not accepted in time, the release candidate is submitted as it is.

## 2. Rules for every task

- **API, database, business rules, permissions:** unchanged. No new dependency: CSS Grid and existing components are enough.
- **Command code is not touched:** `lib/pending-command.ts`, `lib/command.ts`, `features/outbound/useOrderCommand.ts`, `features/inbound/useCustodyCommand.ts`, `features/adjustments/useAdjustmentCommand.ts`. A need to change one is written down and waits for review.
- **States:** loading keeps the layout, empty says what to do next, an error replaces only its own panel and offers *Try again*. Use `Loading`, `EmptyState`, `ErrorMessage` from `components/page.tsx`.
- **Reading:** the existing hooks and `warehouseKey`, so that every command refreshes the new views too.
- **Lists:** a list returns at most 200 entries. Read all pages, or say that the view is incomplete.
- **Done** means: the spec's acceptance criteria (section 9), all existing tests, and the new tests of the task.

## 3. Tasks

### VIS-01 Design foundation

| | |
|---|---|
| Objective | One look and one meaning per colour, so that later screens need no own styles. Value: figures are read faster and not misread |
| Existing | `index.css`, `components/{page,stat,meter,tone,tabs,dialog}.tsx`, `layouts/{ManagerShell,WorkerShell,navigation}` |
| New | `Drawer` (from `Dialog`), `SourceTag` (calculated, synthetic), hatched segment in `SegmentedBar`, utilization colour steps as tokens |
| Data, API | None |
| Responsive | Side menu as today; drawer is full width below 640 px |
| Accessibility | Drawer traps focus, closes with Escape, returns focus. Contrast measured |
| Edge cases | Long codes and names, zero, very large numbers |
| Acceptance | Existing screens keep their content and headings |
| Tests | Menu, dialog and shell tests as before. Drawer focus in the browser |
| Depends on, risk | Nothing. Low; visible everywhere, so keep it small |

### VIS-02 Control tower

| | |
|---|---|
| Objective | Answer "what must I do first, and where?" on the first screen (V-01) |
| Existing | `features/overview/OverviewPage.tsx`, `StockBreakdown`, `useOrderCounts`, `Recommendations.tsx` |
| New | `AttentionList` with a pure function `attention.ts` that ranks and removes duplicates; compact `FloorPlan` |
| Data | `inventory/summary`, `orders` (counts), `inbound-orders`, `tasks?status=ACTIVE`, `exceptions?status=OPEN`, `planning/report`, `locations` |
| API changes | None. *Replenishment* is not built (FR-007, P1): show shortage only |
| Responsive | Two columns from 1100 px, then one: attention list before the plan |
| States | Each panel on its own. "Nothing needs attention" only if every source was read; otherwise name the missing one |
| Accessibility | List of links, each with its full reason as text |
| Edge cases | Same problem from several sources; planning without history; more than eight entries; more than 200 tasks |
| Acceptance | Each figure equals its source screen. One problem appears once |
| Tests | Unit: ranking, duplicates, missing source. Browser: figures against the API, links |
| Depends on, risk | VIS-01, VIS-03. Medium: existing tests use the overview |

### VIS-03 Floor plan

| | |
|---|---|
| Objective | See the warehouse as a place: how full, what is blocked, where the problem is (V-02, V-08). Owner's priority |
| Existing | `features/setup/data.ts` (`useZones`, `useLocations`), `features/planning/utilization.ts`, `tasks/data.ts`, inventory queries |
| New | `features/floor-plan/`: `layout.ts` (areas, zones, aisles, natural order), `load.ts` (tighter limit, colour step, words), `data.ts`, `FloorPlan`, `LocationTile`, `LocationDrawer`, `Legend`, `FloorPlanPage`. Route `/manager/floor-plan` |
| Data | `zones`, `locations` (all pages), `tasks?status=ACTIVE`, `exceptions?status=OPEN`, `inventory/balances` by location, condition or product |
| API changes | None needed. Not available: temperature, hazard class, bins, measured positions, "free for this product". Name them in the spec, do not estimate |
| Responsive | Three areas side by side from 760 px, stacked below. Tiles wrap |
| States | Grey tiles; "Add a zone, then its locations"; error with *Try again*. If tasks fail, the plan stays and says so |
| Accessibility | Each tile is a button with a full sentence. Arrow keys move, Enter opens, Escape returns. Table with the same content |
| Edge cases | No limit; unknown weight; above 100%; blocked with stock; inactive; no aisle; empty zone; zone of mixed types; more than 200 locations |
| Acceptance | `DRY-B2` shows 100% weight. Product mode adds up to the product's physical stock. The address restores zone, location and mode |
| Tests | Unit: all layout and load rules. Browser: keyboard only, 390 px, error, figures against the API, a worker has no access |
| Depends on, risk | VIS-01. Medium: several requests, so figures can differ for a moment. Show the time of reading |

### VIS-04 Inventory

| | |
|---|---|
| Objective | See per product what can be used and where it is (V-05) |
| Existing | `features/inventory/{InventoryPage,StockBreakdown,data}.tsx` |
| New | Small split bar per product; `WhereIsIt`: link to the floor plan in product mode, and the batches |
| Data, API | `inventory/summary`, `inventory/balances?skuId=…`. No change |
| Responsive | Table scrolls inside its panel; bar moves below the product name on phones |
| States | Product without stock: "No stock recorded" |
| Accessibility | All current columns stay available in the detail table |
| Edge cases | One unit counted in two states: no bar, as today (`totals.other === null`). Expired, frozen, deficit. Unidentified goods belong to no product |
| Acceptance | Parts of the bar add up to physical stock |
| Tests | Unit: parts per product. Browser: product to place and back |
| Depends on, risk | VIS-03. Low |

### VIS-05 Workflows

| | |
|---|---|
| Objective | Show units and their place for orders, cancellations and deliveries; make planning readable (V-04, V-06, V-07, V-10, V-16) |
| Existing | `orders/OrderPage.tsx`, `outbound/{FulfilmentPanel,RecoveryTools}.tsx`, `inbound/InboundOrderPage.tsx`, `tasks/TasksPage.tsx`, `planning/PlanningPage.tsx` |
| New | `QuantityBar` use in each page; `orders/CancellationSummary.tsx` with a pure function that accounts for the units; `OrderHistory`; `inbound/WhereReceived.tsx`; people bars |
| Data | `orders/:id`, `orders/:id/outbound`, `inventory/movements` (`skuId`, `type`), `audit` for the order, `inbound-orders/:id`, `planning/report` |
| API changes | None. An order filter for movements would be simpler; list it for later |
| Responsive | Summary first, then tables |
| States | If movements cannot be read completely, show only "still with the order" and the link to the history |
| Accessibility | Bars have text; the history is a list |
| Edge cases | Partly picked, short-picked, repacked, replaced stock, cancelled before picking, package that may have left (D-036), expired goods |
| Acceptance | No step line while or after cancelling. 12 = 6 returned + 2 lost + 4 with the order in the scripted example. Existing commands and their recovery are the same components as before |
| Tests | Unit: accounting, including "does not add up". Browser: existing recovery tests unchanged |
| Depends on, risk | VIS-01. **Highest risk:** these pages start commands. Change the display around the forms, not the forms |

### VIS-06 Worker task

| | |
|---|---|
| Objective | The worker sees the result of *Confirm* (V-15) |
| Existing | `tasks/TaskWork.tsx`, `outbound/PackageWork.tsx`, `components/{scan-field,pending-banner}.tsx` |
| New | One result area that is scrolled into view and focused when a result arrives; error text at the refused field from `details.field` |
| Data, API | None |
| Responsive | 390 × 844 px and 360 × 640 px |
| States | Sending, not confirmed yet, refused, recorded, not recorded because of a hold |
| Accessibility | Announced once. Focus does not jump while the worker types |
| Edge cases | Reload with a saved command; task completed, so the form disappears; two refusals in a row |
| Acceptance | All five results are visible without scrolling. `pending-recovery` and `held-recovery` pass without changes |
| Tests | Browser: position of the message after each result |
| Depends on, risk | Nothing. Medium: next to safety code. Only place and focus change, never the command itself |

### VIS-07 Validation

Lint, type check, build, unit and browser tests on a new database; screenshots at 1440 and 390 px; keyboard; loading and error; a second warehouse stays invisible; figures against the API. Then a handoff with changed files, limits and a checklist for the independent review.
