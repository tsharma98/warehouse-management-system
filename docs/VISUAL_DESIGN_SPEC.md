# Visual design specification

Claude Code, 2026-12-15. **A proposal. Nothing is implemented, and nothing is approved.** Implementation starts only after the release is accepted and merged to `main`.

**See it:** open [design/control-tower-mockup.html](design/control-tower-mockup.html) in a browser. It is a working mockup with the demo warehouse's real figures. It proves the layout rules below, and it is not application code.

> **The assignment arrived cut off** in WP5, after "Cancellation, loss and". WP1 to WP4 and the first three points of WP5 are covered as written. Cancellation, loss and recovery are covered as far as the sentence suggests. Anything after that is unknown and needs the owner's full text.

## 1. Summary

1. **The floor plan needs no new data and no new API.** Zones, location types, limits, live load, blocked state and aisle, rack and level already exist.
2. **Make the floor plan the centre of the overview**, next to one ranked list of what needs attention. Today the overview has 17 to 19 links and 10 to 11 charts of equal weight.
3. **Colour a location by its tighter limit, not by units.** In the demo, `DRY-B2` holds 20 of 100 units but is at 100% of its weight limit. Colour by units would show it as almost empty.
4. **Keep the current design tokens and components.** They are sound. The problem is priority and text, not style.
5. **Build it in five small pull requests** (section 9). The first two deliver the floor plan.

## 2. What the screens show today

Reviewed in Chromium on `c4f338b` with demo data: 15 manager screens at 1440 px, the worker queue and one worker task at 390 px, and the sign-in page. The codes are used in section 9.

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
| V-14 | Sign-in | Plain and sufficient | — |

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

**New components, all local:** `FloorPlan`, `LocationTile`, `LocationDrawer`, `AttentionList`, `QuantityFlow`, `Legend`. No new dependency.

## 4. Control tower

It replaces the content of the overview. Top to bottom: floor plan with the attention list beside it, stock, then inbound, orders, and workforce.

**There is no health score.** A single number would hide the cause, and no approved rule defines one. "Health" is the ranked list: empty means that nothing waits.

### Attention list

One list instead of four. Each entry has a kind, a subject, a reason with figures, and one link. Order:

1. Work that cannot continue: tasks waiting for a manager, open exceptions, orders on hold or without stock.
2. Limits: above a limit first, then from 85%.
3. Expired goods, then goods close to expiry.
4. Planning: projected shortage, missing workers.

Within a group the oldest comes first, where a time exists. Show eight, then "Show all". One subject appears once: the planning advice `DISCREPANCY` repeats an open exception and is dropped when that exception is listed.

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

Code, one value in words, and at most two marks: open exceptions and the number of active tasks. A switch selects what the colour means.

| Colour by | Value | Source |
|---|---|---|
| **Utilization** (default) | The higher of units ÷ unit limit and weight ÷ weight limit, with "weight" written if that one decides | `locations`: `load.effectiveUnits`, `effectiveWeightG`, `unitCapacity`, `maxWeightG` |
| **Held stock** | Units on QC hold, rejected, damaged, restricted, plus unidentified | `inventory/balances`, one request per condition; `load.unidentifiedUnits` |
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

One component, `QuantityFlow`: a row of steps with a number each, the current one marked, problems below the step where they happened. Units are always written out.

| Screen | Steps and source | Problems shown |
|---|---|---|
| **Delivery** (V-06) | Expected → Received → Waiting for inspection → Accepted, not yet stored → In storage. From `inbound-orders/:id`: `lines`, and `stock` by `condition` and `locationType` | Held, rejected, unexpected, closed short |
| **Order** (V-07) | Ordered → Reserved → Picked → Packed → Staged → Dispatched. From `lines` (`storage`, `custody`, `dispatched`) and the package status in `orders/:id/outbound` | Deficit, invalid stock, hold reason |
| **Stock** (V-05) | The segmented bar, and the same bar small in each product row. A product opens "Where is it": `inventory/balances?skuId=…`, marked on the floor plan | Held, expired, frozen, deficit |
| **Cancellation** | Units still in the order's custody, and the open recovery tasks. From `custody` and `tasks` in `orders/:id/outbound` | Work not stopped yet, open exception |

**Do not invent numbers**
- Steps of a delivery do not have to add up to "received". Goods that were picked, dispatched, lost or removed have left its stock list. Show the rest as "No longer here", not as missing.
- The order list has no package status. A released order can be shown as *picking* or *staged* only on its own page.
- The system does not record how many units of a delivery were ever inspected. Show what waits now.
- If a departure is incomplete or unclear, the order stays blocked (D-036). Show "Waiting for a decision", never "Dispatched".
- No order endpoint says how many units were returned and how many were lost, and movements cannot be filtered by order. Link to the order's change history instead. Figures would need a small addition to the API. Never claim that everything came back (finding UX-03).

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
| 1 | Is the 2D floor plan in scope? FR-012 and FR-022 cover a dashboard and utilization. FR-025 is a **3D** viewer, and P1. No approved requirement names a 2D plan | Approve it as a new requirement that presents existing data, and state that it does not fulfil FR-025 |
| 2 | Approve this specification and the mockup as direction | Yes, after the release is accepted |
| 3 | D-038, pages and drawers | Needed before work starts. Wait for Codex, as before |
| 4 | Send the part of the assignment that was cut off | Before Step 2 in section 9 |

**Risk:** this rebuilds the screens that were corrected twice for recording goods twice. The plan and the control tower only read data. Any command started from them must use the existing screens and their recovery, not new buttons.

## 9. Implementation plan

Starts from the merged `main`. One pull request each, reviewed by the other agent. Read-only, no API, migration or dependency change.

| Step | Content | Fixes | Done when |
|---|---|---|---|
| Step 1 | `FloorPlan` page: layout rules, utilization, legend, drawer, table link, keyboard | V-02, V-08 | Unit tests for rules 1 to 5, for "tighter limit" and for unknown values. Browser tests: keyboard only, 390 px, error, empty. `DRY-B2` shows 100% weight |
| Step 2 | Control tower: plan, attention list, stock bar. Held stock and active work as colour modes | V-01 | Each figure equals its source screen in a test. One exception appears once |
| Step 3 | `QuantityFlow` on delivery and order | V-06, V-07 | Tests with a partly picked, a held, a cancelled and a blocked order |
| Step 4 | Audit and planning | V-03, V-04 | The audit page of the demo is under two screens high. No information is lost |
| Step 5 | Inventory, tasks, exceptions | V-05, V-10, V-11 | — |

**After each step:** all existing suites pass, above all `pending-recovery`. Old browser tests may change only where a heading or place changed, never in what they check.

If time allows one step only, choose **Step 1**. It is the most visible gain and touches no existing screen except the menu.

## 10. Not proposed

A CAD editor, 3D, live positions of workers, routes, simulated movement, a health score, a dark theme, a component library.
