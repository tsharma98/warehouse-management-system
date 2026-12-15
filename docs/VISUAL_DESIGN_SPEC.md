# Visual design specification

> **Historical record (marked 2026-12-16).** Implemented in `c226022` and extended by UX-01 (camera, D-045), UX-02 (styling, D-044) and UX-03 (3D and control tower, D-046). The open questions of section 8 were decided: FR-030 approved, visual direction approved as D-040. Current state: [SUBMISSION](SUBMISSION.md).

Claude Code, 2026-12-15. A proposal for the owner and for the implementer. The product decisions in section 8 are open.

- **See it:** [control tower and floor plan](design/control-tower-mockup.html), and [orders, cancellation, delivery, planning and the worker task](design/workflows-mockup.html). Both open in a browser, use demo figures, and are not application code.
- **Build it:** [VISUAL_IMPLEMENTATION_PLAN.md](VISUAL_IMPLEMENTATION_PLAN.md).
- **Status:** on 2026-12-15 the owner authorized implementation on the separate branch `claude/visual-wms`. The release candidate on `claude/release-integration` does not change. Built there on the same day: [VISUAL_HANDOFF.md](VISUAL_HANDOFF.md).

## 1. Summary

1. **The floor plan needs no new data and no new API.** Zones, location types, limits, live load, blocked state and aisle, rack and level already exist.
2. **Make the floor plan the centre of the overview**, next to one ranked list of what needs attention. Today the overview has 17 to 19 links and 10 to 11 charts of equal weight.
3. **Colour a location by its tighter limit, not by units.** In the demo, `DRY-B2` holds 20 of 100 units but is at 100% of its weight limit. Colour by units would show it as almost empty.
4. **Keep the current design tokens and components.** They are sound. The problem is priority and text, not style.
5. **Show quantities, not only steps.** An order with 14 of 20 units picked looks like an unpicked one today, and a cancelled order does not say where its goods went.
6. **Put the answer where the worker is looking.** After *Confirm*, the result appears above the visible part of a phone screen (V-15).

## 2. What the screens show today

Reviewed in Chromium on `c4f338b` with demo data: 15 manager screens at 1440 px, the worker queue and one worker task at 390 px, and the sign-in page. The codes are used in the plan. A second run added an order in picking, a cancelled order with returned and lost goods, a half-received delivery, and the synthetic forecast.

| ID | Screen | Finding | Weight |
|---|---|---|---|
| V-01 | Overview | Everything has the same weight. The same exception appears four times: card, menu badge, recommendation, latest exceptions. Nothing says what to do first | High |
| V-02 | All | No screen shows the warehouse as a place. Location, stock, work and problems are on four separate screens | High |
| V-03 | Audit trail | 6,800 px high for a small demo. Every change is fully expanded, records are shown as shortened ids (`817b55f1…`) | High |
| V-04 | Planning | 3,400 px on one page. Without demand history, most figures read "Unavailable", each separately. The settings form sits below everything | High |
| V-05 | Inventory | Ten number columns per product, most of them zero. No picture of the proportions, and no way from a product to where it is | Medium |
| V-06 | Delivery | Expected, received, inspected, held and stored are spread over four tables. The route of the goods has to be worked out | Medium |
| V-07 | Order | The step line is good. It does not show quantities, so a partly picked order looks like an unpicked one. An empty task table takes the best space | Medium |
| V-08 | Zones | A list of names and a Rename button. No load, no limits, no link to its locations | Medium |
| V-09 | Locations | Good: limits, load and unknown weight are honest. Sorted by code only, so full or blocked places do not stand out | Low |
| V-10 | Tasks | Only a list. Who is overloaded and which work waits for a manager is visible only on the overview | Medium |
| V-11 | Exceptions | Clear, and the action is next to the problem. Age is not shown | Low |
| V-12 | Orders, Inbound | Clear. Zeros compete with the figures that matter | Low |
| V-13 | Worker task | Good: one task, large number, clear scan order. **Do not redesign it** | — |
| **V-15** | Worker task | **The result of *Confirm* is out of sight.** Measured at 390 × 844 px: the refusal is 374 px above the visible area, "Not confirmed yet" 584 px, "recorded" 363 px. After a failure the focus is lost. Screen readers announce it, but a person looking at the screen sees no reason. Nothing is recorded wrongly | High |
| V-16 | Cancelled order | 12 units were ordered and picked, 6 returned, 2 lost. The page shows "Ordered 12, Picked 4" and does not explain the other 8. The package says "Needs packing", although nothing will be packed | High |
| V-14 | Sign-in | Plain and sufficient | — |

**Evidence** (demo data, `c4f338b`)

| Screen | Shows |
|---|---|
| [Overview](design/evidence/before-overview.jpg) | V-01, V-02 |
| [Inventory](design/evidence/before-inventory.jpg) | V-05 |
| [Delivery](design/evidence/before-delivery.jpg) | V-06 |
| [Order in picking](design/evidence/before-order-picking.jpg) | V-07 |
| [Cancelled order](design/evidence/before-order-cancelling.jpg) | V-16 |
| [Planning, synthetic history](design/evidence/before-planning-synthetic.jpg) | V-04 |
| Worker: [task](design/evidence/before-worker-pick.jpg), [after a wrong scan](design/evidence/before-worker-refused.jpg), [after a lost answer](design/evidence/before-worker-pending.jpg) | V-13, V-15. The last two show exactly what the worker sees after *Confirm* |

## 3. Design system

Based on the tokens in `apps/web/src/index.css`. Linear is the reference for density and restraint, Stripe for tables and figures.

| Topic | Rule |
|---|---|
| **Type** | System sans. Page title 20 px, panel title 14 px, body 14 px, table and secondary 13 px, smallest 12 px. Key figures 22 px. All numbers use tabular figures. Codes use the monospace font |
| **Space** | Steps of 4 px. Panels 16 px inside, 16 px apart. Table rows 40 px. Touch targets at least 44 px for workers |
| **Colour** | One accent, the existing blue, for actions, links and focus. Everything else is neutral, or carries a meaning |
| **Status** | The five existing tones: neutral, info, good, warn, bad. Red only for something broken or above a limit, amber for something that needs a person. Done is neutral or green, never louder than a problem |
| **Never colour alone** | Each status has a word or an icon |
| **Navigation** | Keep the dark side menu and its groups. Add *Floor plan* below *Overview*. No second navigation level |
| **Cards** | White, thin border, no shadow, no coloured frame. A card has one subject and one link to its screen |
| **Tables** | Figures right-aligned, zeros grey, one row action visible. At most six columns by default; the rest in the drawer |
| **Forms** | Labels above, hints below, errors at the field. Unchanged |
| **Charts** | Only horizontal bars and one segmented bar. No pie, gauge, 3D or decoration. Every chart prints its numbers |
| **Timelines** | One line per event: time, person, sentence. Details on demand |
| **Drawers** | For details and short commands; pages for records (D-038, proposed) |
| **Motion** | Only drawer and focus, at most 150 ms. Nothing pulses. Reduced motion is respected today; keep it |
| **Empty, loading, error** | Empty says what to do next. Loading keeps the layout still. An error replaces only its own panel |
| **Widths** | From 1100 px two columns, below that one. From 760 px the floor plan is drawn side by side, below that its three areas stack |
| **Accessibility** | Text contrast at least 4.5:1, and 3:1 for tile borders and focus. Check the final colours with a tool, also for colour blindness |

### Three kinds of figures

| Kind | Example | Look |
|---|---|---|
| **Recorded** | Units at a location | Solid bar, no label. This is the normal case |
| **Calculated** from records and settings | Utilization, hours, shortage | The panel says "Calculated" and names the rule or links to it |
| **From synthetic demo history** | Forecast in the demo | Hatched bar, and the label "Synthetic demo history" stays visible on every panel that uses it |

A figure calculated from a synthetic forecast carries both labels. Stock, orders and recorded losses stay recorded, also when the synthetic forecast is selected.

**One colour per meaning, on every screen:** blue available or in storage, green reserved, violet picked for an order, amber waiting for inspection, red held, rejected or lost, grey accepted but not reservable. The existing chart tokens were checked with a palette validator on white: every neighbouring pair is distinguishable for colour-blind readers. Amber has a contrast of only 2.5:1, so its number is always printed.

**New components, all local:** `FloorPlan`, `LocationTile`, `LocationDrawer`, `AttentionList`, `QuantityBar`, `Legend`. No new dependency.

## 4. Control tower

It replaces the content of the overview. Top to bottom: the warehouse by zone with the attention list beside it, stock, then inbound, orders, and workforce.

**Changed in `c226022`** (VQ-01): one card per zone instead of the complete floor plan, so the page stays short in a large warehouse. Single locations are only on the floor plan.

**There is no health score.** A single number would hide the cause, and no approved rule defines one. "Health" is the ranked list: empty means that nothing waits.

### Attention list

One list instead of four. Each entry has a kind, a subject, a reason with figures, and one link. Order:

1. Work that cannot continue: tasks waiting for a manager, open exceptions, orders on hold or without stock.
2. Places above a limit.
3. Expired goods.
4. Goods close to expiry.
5. Places at 85 to 100% of a limit.
6. Planning: projected shortage, missing workers.

This order was changed in `c226022` (VQ-02): nearly full places are usual for storage and had hidden expired goods. Reasons and tie rules: [quality report](VISUAL_QA_REPORT.md#corrections-after-this-report).

Within a step the oldest comes first, where a time exists. Three or more entries of one kind are one line with their number, which opens to all of them. Nothing is cut off. One subject appears once: the planning advice `DISCREPANCY` repeats an open exception and is dropped when that exception is listed.

### Metrics

Every figure comes from an existing endpoint under `/api/v1/warehouses/:id`.

| Metric | Definition | Source | Leads to |
|---|---|---|---|
| Physical units | All recorded, identified units, in any condition | `inventory/summary`, sum of `physical` | Inventory |
| Available | Units that can be reserved now | same, `available` | Inventory |
| Reserved | Units in storage promised to orders | same, `reserved` | Orders, Reserved |
| Picked | Units picked, packed or staged for an order | same, `fulfilmentCustody` | Orders, Released |
| Held or restricted | QC hold, rejected, damaged, restricted | same, `restricted` | Inventory, by condition |
| Waiting for inspection | Condition `PENDING_QC` | same, `byCondition` | Tasks, Inspect |
| Unidentified | Units without a known product. **Not part of physical** | same, `unidentified.units` | Exceptions |
| Reserved without stock | Deficit of all orders | same, `deficit` | Orders on hold |
| Open exceptions | Status `OPEN` | `exceptions?status=OPEN`, `page.total` | Exceptions |
| Tasks waiting for a manager | Status `EXCEPTION` | `tasks?status=EXCEPTION`, `page.total` | Tasks, filtered |
| Inbound received | Received of expected, over open deliveries | `inbound-orders?state=OPEN` | Delivery |
| Orders by stage | Count per status, and how many are on hold | `orders?lifecycle=…&limit=1`, `page.total` | Orders, filtered |
| Outbound work | Active pick, pack, stage and dispatch tasks | `tasks?status=ACTIVE` | Tasks, by type |
| Location utilization | Section 5 | `locations` | Location drawer |
| Workers required, gap | From hours, rates and forecast | `planning/report`, `workforce` | Planning |
| Projected shortage | Forecast + unbacked orders − available, never below 0 | `planning/report`, `forecast` | Planning, then Inbound |

**Rules**
- A list is complete only if `page.total` equals the number of items read. Otherwise write "first 200 of 340".
- "Unavailable" is shown once per panel with its reason and the link that fixes it, not once per figure.
- Replenishment is not built (FR-007, P1). The shortage advice says "Review inbound requirements"; do not call it replenishment.
- Each panel shows when it was read. Panels are separate requests, so two figures can differ for a moment. Do not calculate one figure from two panels.

## 5. Floor plan

### What the warehouse model can represent

| Area asked for | In the system? | How |
|---|---|---|
| Receiving | Yes | Location type `RECEIVING` |
| Inspection, QC | Yes, two ways | Type `QC` exists, but inspection happens where the goods are, usually at receiving. The demo has no `QC` location. Show the work, do not draw an area |
| Ambient, cold, hazardous storage | **Partly** | All are type `STORAGE`. The difference is a free-text tag such as `CHILLED` or `CHEMICAL`, and the zone's name. There is no temperature and no hazard class. Show the tag; do not derive "cold" from a name |
| Hold | Yes, two ways | Type `QUARANTINE` is a place. A hold is a condition of the goods and can be at any place. In the demo, ten held units are at receiving and the quarantine place is empty |
| Restricted | As a condition | Goods are restricted, places are *blocked* |
| Packing, staging | Yes | `PACKING`, `STAGING` |
| Dispatch | **No place** | Dispatch is a task at the staging location. Label that area "Staging and dispatch" |
| Aisle, rack, level | Yes, optional text | No separate records. Missing values are possible |
| Shelf, bin | **No** | The location itself is the smallest place |
| Coordinates, size | Yes, optional | Entered by hand, not measured. In the demo `COLD-A1` and `COLD-A2` have the same x and y, because they are stacked |

**Zones and functions are different things.** A zone is a group the manager names. The function belongs to each location. The demo zone "Receiving" contains a receiving and a quarantine location. The plan therefore draws zones as boxes and writes the function on each tile.

### Layout rules

The same data always gives the same picture. No position is stored.

1. Three areas from left to right: **In** (`RECEIVING`, `QC`, `QUARANTINE`), **Storage** (`STORAGE`), **Out** (`PACKING`, `STAGING`).
2. A zone is placed by the type of most of its locations. On a tie, the order in rule 1 decides. Zones are sorted by code.
3. Inside a zone: one row per aisle, then rack, level and code, with numbers in natural order (2 before 10).
4. Locations without an aisle come last, under "No aisle recorded". Nothing is guessed from the code.
5. Inactive locations are hidden; a switch shows them.
6. The plan always says: **"Schematic: arranged by zone, aisle and rack. Not a measured drawing."**

A view by coordinates is left out on purpose: the values are optional, unchecked, and equal for stacked places.

### What a tile shows

Code, one value in words, and at most two marks: open exceptions and the number of active tasks. A blocked place says so and still shows its load. A switch selects what the colour means.

| Colour by | Value | Source |
|---|---|---|
| **Utilization** (default) | The higher of units ÷ unit limit and weight ÷ weight limit, with "weight" written if that one decides | `locations`: `load.effectiveUnits`, `effectiveWeightG`, `unitCapacity`, `maxWeightG` |
| **Held stock** | Units on QC hold, rejected, damaged, restricted, plus unidentified | `inventory/balances`, one request per condition; `load.unidentifiedUnits` |
| **Product** | Units of one chosen product at each place, all others pale. The total of the tiles equals the physical stock of the product | `inventory/balances?skuId=…` |
| **Active work** | Open, running and waiting tasks whose source or destination is here | `tasks?status=ACTIVE` |

| Utilization | Look | Word |
|---|---|---|
| 0 | White | Empty |
| Below 25, 50, 85% | Three steps of blue | Percent |
| 85 to 100% | Amber. The same 85% as the planning advice | Percent |
| Above 100% | Red | Percent |
| No limit set, or the needed load is unknown | Light stripes | "35 units, no limit" |
| Blocked | Grey stripes | "Blocked" |

**Honest values**
- Load counts stored, unidentified and incoming goods, as everywhere else in the system. The drawer lists the three parts.
- Weight is unknown as soon as one item has no weight or goods are unidentified. Unknown is never 0%. If the unit limit is known, the tile shows that share, and the drawer says "Weight: unknown".
- **A zone total** adds units only over locations that have a unit limit and names the rest: "120 / 180 units, 1 without a limit". It is not a limit that the system enforces.
- **Occupied** means stored or unidentified goods are there. **Empty** means neither, and nothing on its way.
- The plan never says that a place is "free for" a product. That depends on tags, weight, mixing rules and reservations. Only `inbound/putaway-destinations` can answer it.

### Use

- **Click or Enter** on a tile opens the drawer: load, limits, position, tags, stock by batch and condition, active tasks, open exceptions. Links go to movements, tasks, the exception and the location form.
- **Click on a zone name** shows only that zone, larger, with its address in the URL.
- The address keeps zone, location and colour mode, so a view can be shared and reloaded.
- **Keyboard:** Tab enters the plan once per zone. Arrow keys move between tiles, Enter opens, Escape closes and returns to the tile.
- **Screen readers:** each tile has a full sentence, for example "DRY-B2, storage, 100% of weight limit, 20 units stored". "Show as table" opens the locations list with the same filter; it is the complete text alternative.
- **Loading:** grey boxes in the same layout. **No zones:** "Add a zone, then its locations", with the link. **Error:** message and Retry; the attention list keeps working. If only tasks or exceptions fail, the plan stays and says "Work marks are unavailable".
- **Refresh:** when the window gets focus, after each own command, and with a button. Not live; the time of reading is shown.
- **Several warehouses:** the data model allows one user several, the first release uses only the first (`primaryMembership`). Keep that. A selector appears only when a user manages more than one, and needs its own decision.
- **Roles:** managers only. The location list is closed to workers on the server.

### How to draw it

| Option | For | Against | Verdict |
|---|---|---|---|
| **HTML with CSS Grid** | Real buttons and text, keyboard and screen reader work, wraps on small screens, uses existing styles, easy to test | No free positions | **Use this** |
| SVG | Free positions and shapes, zoom | Text does not wrap, focus and phone layout are extra work | Only if real coordinates become a requirement |
| Canvas | Thousands of shapes | Nothing is accessible by itself | No |
| Chart or map library | Ready-made zoom | New dependency for boxes in rows | No |

**Limits:** one page of `locations` has 200 entries. Read further pages until complete. Up to about 500 tiles is a reasonable target, to be measured before it is promised; above that, start with zones only. If reading takes too long, add one endpoint `GET /floor-plan` that returns everything from one snapshot. That would also remove small differences between requests. It is not needed first.

## 6. Workflows

**One question per panel: how many units, and where are they now?** `QuantityBar` is one bar split into parts, each with its name and number. A step line is used only where work really moves forward.

### Order (V-07)
- While picking: "14 of 20 units picked", split into picked and still to pick. Source: `lines[].custody`, `storage`, `quantity`.
- Pack, stage and dispatch belong to the whole package and have no unit count. Source: package status in `orders/:id/outbound`.
- Beside it: what happens now, who does it, and what blocks it.
- A hold or a deficit interrupts the line with its reason. It is never shown as a step.

### Cancellation, loss and recovery (V-16)
- **No step line.** The question is: "12 units were picked. Where are they now?" Returned, recorded as lost, still with the order.
- "Before this order can close" lists what is missing: work that has not stopped, units to return or write off, a hold.
- "What happened" lists the order's events with person and reason, from `audit?entityType=order&entityId=…`.
- The package status is hidden, because nothing will be packed.

**The three numbers need no new API.** Checked on a real order in the demo: 12 = 6 + 2 + 4.

| Part | Source |
|---|---|
| Picked | Movements `PICK` whose `taskId` is in `orders/:id/outbound`, `tasks` |
| Returned | Movements `RECOVERY`, same rule |
| Lost | Movements `ADJUSTMENT_LOSS` whose `source.commitmentId` is one of the order's `commitments` |
| Still with the order | `custody` in `orders/:id/outbound` |

Movements can be filtered by product and type only, so all pages must be read. **If the parts do not add up, or not all pages were read, show only "still with the order" and link to the change history.** If a package may have left, nothing is guessed: "Waiting for a decision" (D-036).

### Delivery (V-06)
- "25 of 64 units received", then: "Where are the 25 units now?" Waiting for inspection, accepted but not put away, in storage, held or rejected. Source: `stock` by `condition` and `locationType`.
- Units that were picked, dispatched, lost or removed have left this list. The rest is called "No longer in this delivery's stock", not "missing".
- The system does not record how many units of a delivery were ever inspected. Only what waits now is shown.

### Workforce and tasks (V-10)
- Per person: tasks running, not started, waiting for a manager. People without tasks are listed too. Source: `tasks?status=ACTIVE`, `tasks/assignees`.
- Hours per operation: known work solid, forecast hatched. Source: `planning/report`, `workforce`.
- No ranking of people and no speed per person. The data does not support it, and no requirement asks for it.

### Demand and shortage (V-04)
- Per product two bars on one scale: what is needed (forecast, plus open orders without stock) and what is available now. Then "54 short" or "Enough".
- Expected deliveries are not part of the calculation. The panel says so.
- Without enough history there is no forecast bar and no zero, only one message with the missing days.

### Inventory and capacity (V-05)
- Each product row has the same split bar as the overview. A product opens "Where is it": the floor plan in product mode, and the list by batch.

## 6b. Worker task

The flow stays as it is: one task, scans in order, one *Confirm*. No dashboards.

| Change | Why |
|---|---|
| Result directly above *Confirm*, scrolled into view and focused | V-15 |
| A refused scan marks its field. The server already names it (`details.field`) | The worker sees what to scan again |
| Location, quantity and batch fit on one phone screen | Less scrolling before the first scan |

Kept exactly: 52 px controls, Enter moves to the next field, the saved request and its recovery, the texts of "Not recorded", "Not confirmed yet" and "recorded", and the server's check of every scan. **This change touches the display of command results. It must not change when a command is sent, saved, retried or discarded.**

## 7. Other screens

| Screen | Change |
|---|---|
| Audit (V-03) | One line per event: "Demo Worker confirmed 32 units of task Put away". Fields and ids open on demand. Group events of one action |
| Planning (V-04) | Three tabs: Advice, Plan, Assumptions. If history is missing, one message at the top explains it and links to the setting |
| Tasks (V-10) | A bar per person above the list: open, running, waiting for a manager. Click filters the list |
| Zones (V-08) | Show the number of locations, load and blocked places. The name opens the zone on the floor plan |
| Inventory table (V-05) | Product, where, physical, available, reserved, problems. The other columns move to the drawer |
| Exceptions (V-11) | Add the age. Link the location to the floor plan |

## 8. Accepted risks and decisions needed

| # | Owner decision | Recommendation |
|---|---|---|
| 1 | Is the 2D floor plan in scope? FR-012 and FR-022 cover a dashboard and utilization. FR-025 is a **3D** viewer, and P1. No approved requirement names a 2D plan | Approve **FR-030 (proposed):** "Interactive 2D schematic of configured zones and locations with load, limits, conditions, work and drill-down. Presents existing data. Does not fulfil FR-025" |
| 2 | Approve **D-039 (proposed; recorded and approved as [D-040](DECISIONS.md) on 2026-12-15, because D-039 was already used):** the rules of sections 3 to 6 as visual direction: tighter limit decides the colour, no health score, three kinds of figures, no step line for cancellations | Yes |
| 3 | D-038, pages and drawers | Still proposed. The visual branch keeps the existing split |
| 4 | V-15: worker messages out of sight | Decide whether it must be fixed in the release candidate. It is not a data error, but it makes a refused scan easy to miss |

**Risk:** this rebuilds the screens that were corrected twice for recording goods twice. The plan and the control tower only read data. Any command started from them must use the existing screens and their recovery, not new buttons.

## 9. Acceptance criteria

**Visual**
- The first screen at 1440 × 900 shows the plan and the most urgent item.
- Each colour has one meaning on all screens, and each mark has a word or a number.
- No text is cut off and nothing scrolls sideways at 390, 768, 1024 and 1440 px. Wide tables may scroll inside their panel.

**Functional**
- Each figure equals the one on its source screen.
- `DRY-B2` in the demo shows 100% weight, not 20%.
- Unknown load, missing limits and incomplete lists are named, never shown as 0.
- A problem appears once in the attention list, and every entry opens the place where it is solved.
- A cancelled order shows no step line.
- A panel that fails does not take the others down.

**Accessibility**
- All of it works with the keyboard, with visible focus. Escape closes a drawer and returns to its tile.
- Text contrast at least 4.5:1, tile borders and focus 3:1.
- Every chart has its numbers as text; the plan has a table with the same content.
- After *Confirm*, the result is visible on a phone without scrolling and is announced.

The sequence, files, tests and the scope for December 16 are in [VISUAL_IMPLEMENTATION_PLAN.md](VISUAL_IMPLEMENTATION_PLAN.md).

## 10. Not proposed

A CAD editor, 3D, live positions of workers, routes, simulated movement, a health score, a dark theme, a component library.
