# Visual WMS: quality report

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. Codex later reviewed `c226022` independently: PASS WITH LIMITATIONS ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)). The text below is kept as written.

For the owner and the independent reviewer. Claude Code, 2026-12-15, application code `83e495c` on `claude/visual-wms`.

**This is the author's own check, not an acceptance.** The same agent built these screens. No code was changed during this check; defects are only recorded.

> **Since then:** VQ-01 to VQ-05 are corrected in `c226022`. See [Corrections](#corrections-after-this-report). Everything else below is the original report on `83e495c`, unchanged.

## 1. Verdict

| Question | Answer |
|---|---|
| Clean and simple? | **Yes.** One visual language, few colours, plain sentences |
| Highly visual? | **Mostly.** The control tower, floor plan, stock, order and delivery screens are. Setup, adjustments and the audit trail are still forms and tables |
| Advanced? | **In the demo, yes. In a full warehouse, not yet.** With 247 locations the control tower becomes about nine screens long, and its list hides expired stock |
| Are the figures right? | **Yes, with one wrong grouping.** Over 9,600 figures were compared with the database. Picked goods of a delivery are shown as if they were still to put away (VQ-04) |
| Ready to show? | **Yes, with the standard demo** and the [walkthrough](VISUAL_DEMO.md) |
| Ready to merge? | **No.** Needs the owner's decisions and an independent review: [integration checklist](VISUAL_INTEGRATION_CHECKLIST.md) |

## 2. How it was checked

| Warehouse | Content |
|---|---|
| Standard demo | `pnpm demo` and `pnpm demo:walkthrough`: 9 locations, 3 products |
| Busy warehouse | Scripted for this check: 247 locations, 9 zones, 19 products, 14 deliveries, 46 active orders, 71 active tasks, 3 open exceptions |

Both ran in a separate, disposable database. Every manager screen and the worker screens were opened in Chromium at 1440 × 900 and 390 × 844.

## 3. Findings

**New** = added by the visual work. **Existing** = also in the release candidate.

### High

| ID | Finding | Evidence | Recommended |
|---|---|---|---|
| VQ-01, new | **The control tower does not scale.** It contains the complete floor plan. With 247 locations it is 8,455 px high (14,688 px on a phone), against 1,719 px in the demo. Stock, deliveries, orders and work start about 7,250 px down | [first screen](design/evidence/qa-busy-control-tower.jpg), [whole page](design/evidence/qa-busy-control-tower-full.jpg) | Show one tile per zone on the control tower, and the locations only on the floor plan. Before use in a real warehouse |
| VQ-02, new | **The attention list hides expired stock.** Of 82 entries, 51 are places 85 to 100% full, which is normal for storage. They come before all 11 expired products (places 61 to 71). Only six entries show at first. Planning itself rates expired stock *Critical* and full places *Warning* | [first screen](design/evidence/qa-busy-control-tower.jpg) | Rank critical advice first, and group full places into one entry. Small change in `attention.ts`. Before use in a real warehouse |
| VQ-03, existing | **More than 200 locations: orders cannot be released or staged on screen.** The order page reads the first 200 locations and then looks for packing and staging places. In the busy warehouse these are numbers 239 to 247, so both lists are empty. "Packing at" shows "—" although a place is recorded. The loss form has the same limit: it offers 200 of 217 stock entries. The README names the limit, but not this effect | [empty list](design/evidence/qa-packing-empty.jpg) | Ask the server for packing and staging places only; the filter exists. Belongs on the release branch, so the owner decides. Cannot happen in the standard demo |

### Medium

| ID | Finding | Evidence | Recommended |
|---|---|---|---|
| VQ-04, both | **Picked goods look as if they still need putaway.** After 6 units of `PO-RICE-01` are picked, the delivery shows 6 "Accepted, outside storage" and offers **Put away…** for them (existing). The new bar counts them the same way, although its note says that picked units leave the list. **The server refuses the action and creates no task, so stock is safe** | [delivery](design/evidence/qa-delivery-picked.jpg) | Name picked goods as such, and remove the button for them. The delivery data does not say which goods are picked, so this needs a small API addition or a place-type rule |
| VQ-05, existing | **The proposed delivery date can be yesterday.** The form takes the date from UTC, not from the warehouse. In India this happens from 00:00 to 05:30. The delivery is then overdue at once | [form](design/evidence/qa-expected-date.jpg): proposes 14 December on business date 15 December | Use the business date of the warehouse. One line. Belongs on the release branch |
| VQ-06, new | **The plan does not look like racks.** Tiles flow from left to right and wrap, so the levels of one rack spread over several rows | [busy floor plan](design/evidence/qa-busy-floor-plan.jpg) | One column per rack, levels stacked. After the owner approves FR-030 |
| VQ-07, new | **Zone totals can be misread.** The plan says "5663 / 12960 units" for a zone that stores 5,995. Its total includes goods on the way and leaves out 9 places without a unit limit. The receiving zone shows 1,287, but 119 are stored | [busy floor plan](design/evidence/qa-busy-floor-plan.jpg) | Say "used or on the way", and show stored units separately |
| VQ-08, new | **Expected goods colour a place that is empty.** `DOCK-03` shows 23% although nothing is there; 4 places in the busy warehouse. This follows the approved capacity rule, but the tile does not say it. The location panel does | [busy floor plan](design/evidence/qa-busy-floor-plan.jpg) | Add "on the way" to the tile |
| VQ-09, both | **Very long pages.** Planning 20,840 px, floor plan table 10,760 px, adjustments 7,904 px, and 43 worker tasks in one list. No search or paging there | Measured in the busy warehouse, 1440 px wide | Search and paging. Planning in tabs is already proposed (V-04) |
| VQ-10, new | **A product in many places is hard to find.** `SALT-1KG` is in 19 of 247 places, and there is no list of them. The total includes expired and held units without saying how many | Product view, busy warehouse | List the places above the plan, with the available units |

### Low

| ID | Finding | Recommended |
|---|---|---|
| VQ-11, both | Two names for one screen: menu "Overview", page "Control tower"; menu "Intelligence & planning", page "Warehouse Intelligence Centre" | Use one name each |
| VQ-12, both | Large numbers have no separator (15531); weights in planning advice are in grams (100000/100000) | Format as elsewhere |
| VQ-13, new | Long location codes break when a tile has two marks; long zone names are cut on the control tower; "No or little room" is sorted by code, not by fullness | With VQ-01 and VQ-06 |
| VQ-14, existing | Two people with the same name cannot be told apart | Show the username when names repeat |
| VQ-15, existing | If the server fails, the message is "Unexpected server response (503)". An order or delivery page then has no title | Plain sentence, keep the title |
| VQ-16, existing | Planning shows its calculation time in the browser's time zone; the other screens use the warehouse's | Use the warehouse's |
| VQ-17, existing | *Create packing task* and *Create dispatch task* can be pressed before the earlier step is finished | Disable with a reason |
| VQ-18, new | The floor plan looks sparse with the demo's 9 locations | Optional: a larger demo warehouse. Only after VQ-01 to VQ-03 |

## 4. By area

| Area | Assessment |
|---|---|
| Hierarchy | Good. The most urgent item is on the first screen. Weak in the busy warehouse (VQ-01, VQ-02) |
| Typography and spacing | Good and consistent. VQ-12, VQ-13 |
| Density | Good in the demo. Too long with much data (VQ-09) |
| Navigation | Consistent; figures link to their screens. VQ-11 |
| Charts | Readable. Every bar has its number, and colour is never the only sign |
| Floor plan | Clear by zone: the [chilled zone](design/evidence/qa-busy-zone.jpg) fits one screen. Weaker as a whole (VQ-06) |
| Phone | No sideways scrolling on any screen. The worker sees the result of each action |
| Accessibility | Text contrast at least 4.5:1 on the 15 views measured now and the 11 screens measured before. On the control tower and the floor plan, the first Tab stop skips to the content, and every stop is visible. **Not tested:** the keyboard on the other screens, and screen readers |
| Loading, empty, error | Tried with slow and failing servers on 7 screens. Each shows progress, then an error with *Try again*. A figure that cannot be read says "Unavailable", never 0. VQ-15 |

Local page loads took 44 to 253 ms. This is not a load test.

## 5. Accuracy of the figures

A script calculated each figure with its own SQL and compared it with the text on the screen.

| Area | Standard demo | Busy warehouse |
|---|---|---|
| Floor plan: units, weight, limits, goods on the way, colours, zone totals, held stock, work, every product in every place | 167 | 8,017 |
| Inventory: each product, totals, zones | 49 | 229 |
| Control tower and workload: counts, stages, tasks, people, deliveries | 25 | 27 |
| Orders, including cancelled ones | 14 | 231 |
| Deliveries | 32 | 70 |
| Planning: demand, shortage, workload, hours, storage | 63 | 680 |
| **Compared** | **350** | **9,254** |
| **Different** | **0** | **0** |

- **After the rehearsed walkthrough** the standard demo was compared again: 350 figures, **2 different**. Both are VQ-04.
- **Why the first round missed it:** no delivery there had goods waiting at packing. Other situations may be missing too.
- **First version of the script:** it reported 52 differences. All were reading errors in the script. They were corrected and everything was run again.
- **Control test:** with expected values made wrong on purpose, 147 of 350 comparisons failed, so the script does detect errors.
- **Not compared:** money values, lists of movements, receipt layers and the audit trail.

Correct but easy to misread: VQ-07, VQ-08, VQ-10. "Orders on hold" also includes orders being cancelled (2 of 7 in the busy warehouse).

## 6. Order of work, if the owner wants more

1. VQ-03 and VQ-05: small, on the release branch, with the owner's agreement.
2. VQ-02, then VQ-01: the largest gain for the control tower.
3. VQ-04: wording and button.
4. VQ-06 to VQ-10 after FR-030 is approved.

None of these blocks a presentation with the standard demo.

---

## Corrections after this report

Claude Code, 2026-12-15, application code `c226022`. Browser code and tests only. **The author's own check again.**

| ID | Correction | Checked |
|---|---|---|
| VQ-01 | One card per zone: stored, on the way and unidentified units, one small square per location, number of full, blocked and empty places, fullest place, exceptions and tasks. The card opens the zone on the floor plan. From 13 zones on, the others are behind a button that says how many need a look | 2,134 px instead of 8,455 px, on a phone 4,901 instead of 14,688 ([screen](design/evidence/final-busy-control-tower.jpg)). Standard demo: 1,589 instead of 1,719 ([screen](design/evidence/final-control-tower.jpg)) |
| VQ-02 | New order, below. Three or more problems of one kind are one line that opens to all | 84 entries in 8 lines. Expired goods are line 6, full places line 8 |
| VQ-03 | The lists ask for the needed type and read to the end (up to 2,000 entries, and say if there are more). Loading, failed and empty lists say so | Packing 4, staging 4, recovery 247 of 247, stock entries 217 of 217. Includes the loss and gain forms |
| VQ-04 | The stock record says which goods belong to an order. These rows are named *Picked for an order* and have no button. **If that record cannot be read, the page says "not known" and offers no putaway or removal** | `PO-RICE-01`: 38 in storage, 6 picked, 0 to put away ([screen](design/evidence/final-delivery-picked.jpg)) |
| VQ-05 | The proposed date is the business date from the server. If it cannot be read, the field stays empty | At 03:38 in India the form proposed 15 December while UTC had the 14th ([screen](design/evidence/final-expected-date.jpg)) |

**Order of the attention list.** It uses the approved advice (BP-32) and the severity that planning gives it. No rule or threshold is new.

1. Stopped work: tasks waiting for a manager, open exceptions, orders on hold, being cancelled or without stock
2. Places above a limit (critical)
3. Expired goods (critical)
4. Goods that expire within the configured days (warning)
5. Places at 85 to 100% of a limit (warning; usual for storage)
6. Forecast: shortage, missing workers

Within a step: the oldest first, then the larger amount, then the earlier demand date, then the code. The same data always gives the same order. A place that is close to both of its limits appears once, at the tighter one.

**Figures compared again** with the script extended by zone cards, the attention list and picked goods: busy warehouse 9,371, standard demo 388, and 417 after the walkthrough. **0 different.** Control test with wrong values: 157 of 420 fail, as intended.

### The other findings

Not corrected; optional work was outside the assignment.

| Finding | Class |
|---|---|
| VQ-07, VQ-08, VQ-09, VQ-14, VQ-15, VQ-16, VQ-17 | Acceptable with explicit limitations |
| VQ-06, VQ-10, VQ-11, VQ-12, VQ-13, VQ-18 | Deferred. In VQ-13, the cut zone names on the control tower are gone |
| **VQ-19, new, existing in the release candidate:** the adjustment form reads *discovery time* and *receipt time* in the time zone of the device, while other screens show warehouse time | Acceptable with explicit limitations |
| **VQ-20, new, existing in the release candidate:** product lists stop at 200 products, and an order looks for the people of its tasks in the first 200 active tasks | Acceptable with explicit limitations |
