# Demo

A 15-minute demonstration and a 30-minute one. All data is synthetic. For a 12-minute tour of the visual screens, use [VISUAL_DEMO.md](VISUAL_DEMO.md).

## Start
Follow [Run the demo](../README.md#2a-the-demo-one-command) in the README. It ends with:

```sh
pnpm build
pnpm demo
```

This empties the demo database, loads the data through the API and serves the app at http://localhost:3200. Sign in as `manager` or `worker` with the `SEED_*` passwords from `.env`. Use two browser profiles so that both can stay signed in. `Ctrl-C` stops it, and `pnpm demo --keep` restarts it without resetting.

**Reset safety.** Both `DEMO_DATABASE_URL` and `DEMO_MIGRATION_DATABASE_URL` must use the same local host, port and disposable database name ending in `_demo`; credentials may differ by role. Query options/fragments are refused. The launcher and reset verify the actual connected destinations before reset/seed. `--keep` requires both connections too and preserves users/sessions without seeding or setup. Use the same loopback spelling in both URLs (for example both `localhost`). The separately targeted hosted `demo:setup` below remains available. Details: [remediation handoff](FINAL_REVIEW_REMEDIATION_HANDOFF.md).

**Older Docker volume?** Only new volumes contain `wms_demo`. To add it to an existing one, without changing other databases:

```sh
docker compose exec -e WMS_DATABASES=wms_demo db bash /wms-db/provision.sh
```

This also sets the two role passwords to the values in the running container.

## Before you present

- [ ] `pnpm build` was run on the commit you show, and `pnpm demo` says "Demo ready". Each version below needs a **fresh reset**: stop the demo and run `pnpm demo` again.
- [ ] Two browser profiles: manager in a wide window, worker in a phone-sized one (390 px). Both are signed in.
- [ ] The worker window has its developer tools open on **Network**, ready to switch to *Offline*.
- [ ] Do not run `pnpm demo:walkthrough` first: it uses the same delivery.
- [ ] Dates below use the warehouse's date (Asia/Kolkata), which the Overview shows.

The worker's task list refreshes every 30 seconds, or at once when its window gets focus. On an order, **Refresh order** shows the worker's progress.

Both versions were rehearsed in Chromium on 2026-12-15, and the figures are what the screens showed. The 15-minute version was rehearsed again on the final candidate `c226022`. The times are estimates; the rehearsal was scripted, so practise once aloud.

## 15 minutes

| Time | Who | Do | Expected |
|---|---|---|---|
| 0:00 | — | Say what the system is for: stock that is always explainable, with managers on desktop and workers on a phone. Show **Overview** | 72 units in the building, 62 available, 10 reserved, 3 unidentified |
| 1:00 | Worker | Open *Receive · MILK-1L*, **Start task**. Scan location `COLD-A1` (wrong), item `MILK-1L`, batch `M1`, expiry in 10 days, quantity 45. **Confirm** | "The scanned location is not the expected location." Nothing is recorded |
| 2:00 | Worker | Correct the location to `RCV-01`. Go **Offline**, then **Confirm** | "Not confirmed yet: Receive 45 units" |
| 2:30 | Worker | Go online, reload the page, **Retry same request** | 55 remaining. The receipt counts once |
| 3:30 | Manager | **Inbound** → `PO-MILK-01` → **Inspect…** on batch M1, inspector *Demo Worker* | A QC task |
| 4:00 | Worker | Open *Inspect (QC)*, start, scan `RCV-01`, `MILK-1L`, `M1`. Accept 40, hold 5 | Task completed |
| 5:00 | Manager | Reload, then **Put away…** on the accepted units. Open the destination list | Only the cold locations can be chosen. `DRY-B1` says why it cannot |
| 5:30 | Worker | Put away to `COLD-A1`: scan source, item, batch, destination | **Inventory**: 45 milk in the building, 40 available, 5 restricted |
| 6:30 | Manager | **Orders** → `SO-RICE-01`. Choose *Demo Worker* and `PACK-01`, **Release order** | The pick is for `R-OLD`, the batch that expires first |
| 7:00 | Worker | Pick 10 from `DRY-B1` to `PACK-01` | Rice: still 44 in the building |
| 7:45 | Both | Manager: back on the order, choose *Demo Worker* again (the choice is lost when you leave the page), **Create packing task**. Worker packs: scan the package code shown, `PACK-01`, item, batch, count 10 | Package packed |
| 8:30 | Both | Manager: staging location `STAGE-01`, **Create staging tasks**. Worker moves it | Package staged |
| 9:15 | Both | Manager: **Create dispatch task**. Worker verifies and confirms the handover | Order *Dispatched*. Rice 44 → 34, only now |
| 10:00 | Manager | `SO-DET-01` → **Allocate** | Asks for 50, has 28: "not done", nothing is reserved |
| 10:30 | Manager | **Intelligence & planning** → *Synthetic demo history* | Milk: forecast 84, available 40, shortage 44. Staffing gap 1. Recorded loss 291.50 INR. Each recommendation links to a screen |
| 12:00 | Manager | **Audit trail** | Who, what, when and why |
| 12:30 | — | Architecture and testing (below) | |
| 14:00 | — | AI collaboration (below) | |

**If you run late,** stop the order after the pick at 7:45 and say that the goods leave the stock only at dispatch.

## 30 minutes

Start from a fresh reset. Steps 1 and 2 are the first three minutes of the short version.

| Time | Who | Do | Expected |
|---|---|---|---|
| 0:00 | — | Introduction and **Overview** | As above |
| 1:00 | Worker | Receive milk `M1` (45, expiry in 10 days), with the wrong scan and the offline retry. Then receive `M2` (45, expiry in 20 days) | 90 of 100 received, 10 remaining |
| 4:00 | Both | Inspect both batches: accept 40 and hold 5 of each. Put `M1` away to `COLD-A1` and `M2` to `COLD-A2` | 90 in the building, 80 available, 10 restricted |
| 8:00 | Manager | **New order** `SO-MILK-01`, 30 `MILK-1L`, **Save order**, **Allocate**, then release to *Demo Worker* and `PACK-01` | *Reserved*, then *Released*. The pick is 30 of `M1` |
| 9:30 | Both | Pick, pack, stage and dispatch | 90 in the building until dispatch. Then 60: 50 available, 10 restricted |
| 13:00 | Manager | **New order** `SO-MILK-02`, 8 `MILK-1L`, allocate and release. The worker picks only **5** | 5 in order custody, 3 reserved |
| 14:00 | Manager | Enter a reason, **Request cancellation** | *Cancelling*, not *Cancelled*: five units are on the packing table |
| 14:30 | Worker | Reload the pick, **Acknowledge stop: no unrecorded movement** | Accepted |
| 15:00 | Manager | Reload. *Verify stopped work…*: choose the pick; scan `COLD-A1`, `MILK-1L`, `M1`; count **5**; give a reason; tick the box; **Reconcile task remainder** | Recorded |
| 16:00 | Manager | *Direct verified physical recovery*: the custody row, quantity 5, destination `COLD-A1`, condition **Accepted**, *Demo Worker*, a reason; **Create recovery task** | A return task. The condition is *Restricted* unless you change it |
| 17:00 | Worker | Return the 5 from `PACK-01` to `COLD-A1`: item, batch, the same expiry date, condition *Accepted* | Order *Cancelled*. Milk is back to 60, with 50 available |
| 18:00 | Manager | **Adjustments** → **New adjustment**: physical loss, rice `R-OLD`, 5 units, "Five bags torn" | Rice 39 in the building. Two lost bags were free, so three reserved ones have no stock |
| 19:00 | Manager | **Orders** → `SO-RICE-01` | On hold, deficit 3 |
| 19:30 | Manager | **Reallocate**, then open *Commitment lineage* | Deficit 0. The record shows which stock replaced which |
| 20:30 | Manager | `SO-DET-01` → **Allocate** | Refused as a whole: 50 wanted, 28 available |
| 21:00 | Manager | **Exceptions** → **Identify units…**: `DETERGENT`, 3 | Detergent 31 in the building, still 28 available: identified goods stay restricted |
| 22:00 | Manager | **Intelligence & planning** → *Synthetic demo history* | Milk 84 − 50 = shortage 34. Rice shortage 5. Loss value 1,841.50 INR (2 × 145.75 + 5 × 310). One worker needed, none available |
| 24:00 | Manager | **Locations** → `DRY-B2`, then **Audit trail** | A 100 kg limit and coordinates; every step above with its person and reason |
| 25:00 | — | Architecture, testing and AI collaboration (below) | |
| 29:00 | — | Limits, and questions | |

## Added for `c0e8b48`: 3D floor plan and camera scanning (2 minutes)

These steps were **not rehearsed with a script** like the ones above. The browser tests cover them (`spatial.spec.ts`, `camera-scan.spec.ts`), and the owner tried both on the hosted application.

| Who | Do | Expected |
|---|---|---|
| Manager | **Overview**: point at the KPI cards, then a zone card | Units per zone, then each location's own bar and percentage. There is never a zone percentage |
| Manager | **Floor plan** → *Show as* **3D layout**. Drag to rotate within limits, scroll to zoom, click a location | Its details open beside the scene. **Reset view** returns to the start |
| Manager | *Colour the plan by* **Held stock**, then **One product** and choose milk | The same locations light up in **2D plan** and **Table**, which share the selection |
| Worker (phone, HTTPS) | Print or show `docs/demo/demo-labels.html` (`pnpm demo:labels`). On a scan field, tap **Scan with camera** and point at the location's label | The field fills and the camera closes. Nothing is sent until **Confirm** |
| Worker | Refuse the camera permission once | A message explains it, and typing still works |

A phone camera needs HTTPS; the local demo on `http://localhost` works only in the same machine's browser. Use the hosted application for a phone.

## What to say

**Architecture** ([details](ARCHITECTURE.md))
- One React app and one Express API with shared request types, on PostgreSQL. It ships as one container.
- Every business action is one database transaction. It locks the warehouse, checks the person and the rules, changes stock, and writes the audit record.
- Stock changes only through recorded movements. The database refuses a direct edit, even from the application's own account.
- The browser saves an action before sending it. After a lost answer it repeats the same request, and the server applies it once.

**Testing** ([results](TEST_PLAN.md))
- 253 unit, 336 database and 65 browser tests. The database tests use a real PostgreSQL and force two actions to collide.
- After the stock scenarios, a separate check recomputes all stock from its movements.
- Say what is not tested: hosting, scanner hardware, load, other browsers.

**AI collaboration** ([case study](AI_CASE_STUDY.md))
- ChatGPT taught the domain and drafted requirements. Claude Code and Codex both built, and reviewed each other's work. The owner decided the rules.
- Best example: after all tests passed, Codex found that a lost answer in the redesigned screen could record five unexpected units as ten. The author's test had repeated the same form and missed it.
- The fixes are not independently accepted, and one release blocker (RV-02) is open. Say so.

## If something goes wrong

| Problem | Do |
|---|---|
| The task is not on the phone | Click into the worker window, or open **My tasks** again |
| "Order changed. Reload before submitting." | **Refresh order**, then repeat. This is the protection against stale screens |
| "Not confirmed yet" | **Retry same request**. Never enter the action again |
| "Too many failed sign-in attempts" | Stop the demo and run `pnpm demo --keep`: the counter is in memory, and the data stays |
| The figures differ | The data was used before. Reset with `pnpm demo` |

## Check it in one command

With a freshly reset demo running, open a second terminal:

```sh
pnpm demo:walkthrough
```

It performs the approved scenario (REQUIREMENTS §5) through the API and checks every quantity. It also covers what the scripts above do not show: an overweight putaway and a repeated dispatch. It works once per reset.

## On a hosted demo
The owner's hosted application is https://mywarehouse.up.railway.app (credentials are given privately). To prepare another one:
`DEMO_URL=https://<app domain> pnpm demo:setup` fills a newly seeded warehouse. See [DEPLOYMENT.md](DEPLOYMENT.md) §4.
