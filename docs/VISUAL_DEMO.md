# Visual WMS: guided walkthrough

For an evaluator, or whoever presents. About 12 minutes. All data is synthetic. This shows the visual interface on `claude/visual-wms`, which is **not yet independently reviewed or part of the release candidate**. The demo of the release candidate is [DEMO.md](DEMO.md).

## Start

1. Follow [Run the demo](../README.md#run-the-demo) on this branch, up to `pnpm build` and `pnpm demo`.
2. In a second terminal: `pnpm demo:walkthrough`. It fills the warehouse with a day of work. It works once after each `pnpm demo`.
3. Open http://localhost:3200 twice: as `manager` in a wide window, and as `worker` in a window 390 px wide, with the developer tools open on **Network**.

Every step and figure below was run by script on 2026-12-15 from this starting point. The times are estimates. Expiry dates count from the day you start.

## Walkthrough

| Time | Show | What to see |
|---|---|---|
| 0:00 | **Overview**, the control tower ([screen](design/evidence/demo-01-control-tower.jpg)) | One open exception, one order on hold. The plan shows where, the list shows what to do first. 153 units in the building, 132 available, 10 reserved, 10 held |
| 1:00 | **Floor plan** ([screen](design/evidence/demo-02-floor-plan.jpg)) | Goods come in on the left and leave on the right. Colour shows how full a place is. Two ambient places are yellow |
| 2:00 | Choose zone *Ambient storage*, then `DRY-B2` ([screen](design/evidence/demo-04-location-weight-limit.jpg)) | **Capacity pressure:** only 20 of 100 units, but 100 of 100 kg. The weight limit is the tighter one, so the place is full |
| 3:00 | **Inventory** ([screen](design/evidence/demo-05-inventory.jpg)) | What the stock can be used for, where it is, and what expires soon |
| 3:30 | At `MILK-1L`, *Where is it?* ([screen](design/evidence/demo-06-locate-product.jpg)) | 60 units in 3 places: 10 at the dock, 10 and 40 in the cold zone |
| 4:00 | *Held stock* ([screen](design/evidence/demo-07-held-stock.jpg)) | The 10 units at the dock are on hold, so 50 of the 60 are available. 3 more units are unidentified |
| 4:30 | **Inbound** → `PO-MILK-01` ([screen](design/evidence/demo-08-delivery.jpg)) | 90 of 100 received, and where those 90 are now |
| 5:00 | Worker: open *Receive · MILK-1L*. Location `COLD-A1` (wrong), item `MILK-1L`, batch `M1`, expiry in 10 days, quantity 10, **Confirm** ([screen](design/evidence/demo-10-worker-wrong-scan.jpg)) | Refused. The message is in view and the field is marked. Nothing is recorded |
| 5:45 | Worker: correct to `RCV-01`, switch to *Offline*, **Confirm** ([screen](design/evidence/demo-11-worker-no-answer.jpg)) | "Not confirmed yet". The system does not guess |
| 6:15 | Worker: go online, **Retry same request** ([screen](design/evidence/demo-12-worker-recorded.jpg)) | Recorded once. Manager, after a reload: 100 received |
| 7:00 | Manager: **Orders** → `SO-RICE-01`, *Demo Worker*, `PACK-01`, **Release order** | "0 of 10 units picked" |
| 7:30 | Worker: open *Pick*, **Start task**. `DRY-B1`, `RICE-5KG`, `R-OLD`, `PACK-01`, quantity **6**, **Confirm** ([screen](design/evidence/demo-13-worker-pick.jpg)) | The oldest batch first. 4 remain |
| 8:15 | Manager: **Refresh order** ([screen](design/evidence/demo-14-order-picking.jpg)) | 6 picked, 4 reserved, 0 without stock |
| 8:45 | **Orders** → `SO-MILK-02` ([screen](design/evidence/demo-15-order-cancelled.jpg)) | A cancelled order: 5 units had been picked, and all 5 were returned |
| 9:30 | **Exceptions** ([screen](design/evidence/demo-16-exceptions.jpg)) | 3 units without a known product. They are counted, but never available |
| 10:00 | **Intelligence & planning** → *Synthetic demo history* ([screen](design/evidence/demo-17-planning.jpg), [workforce](design/evidence/demo-18-workforce.jpg)) | Milk: forecast 84, available 50, shortage 34. Detergent shortage 48. One worker needed, none planned. The page says that this history is invented |
| 11:15 | **Overview** again ([screen](design/evidence/demo-20-control-tower-after.jpg)) | `DRY-B1` went from 88% to 76% and left the list. 163 units in the building, 6 of them picked |
| 11:45 | The same page on a phone ([screen](design/evidence/demo-21-control-tower-phone.jpg)) | The list comes before the plan |

## Say it openly

- The plan is a schematic, not a measured drawing. The page says so.
- Views refresh after your own actions, when the window gets the focus, or with *Refresh*.
- It is designed and rehearsed for this demo size. A test with 247 locations found weak points: [quality report](VISUAL_QA_REPORT.md).
- The author checked it. An independent review is still open.

**Avoid:** opening the delivery `PO-RICE-01` after 7:30. It offers *Put away…* for goods that are already picked. The server refuses it (VQ-04).

## If something goes wrong

| Problem | Do |
|---|---|
| The figures differ | Stop the demo, then `pnpm demo` and `pnpm demo:walkthrough` again |
| The task is not on the phone | Click into the worker window |
| Anything else | [DEMO.md](DEMO.md#if-something-goes-wrong) |
