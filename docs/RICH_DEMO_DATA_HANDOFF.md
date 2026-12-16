# DATA-01 — Rich demonstration data: handoff

2026-12-16 · Claude Code · branch `claude/rich-demo-data`, worktree `wms-rich-demo-data`, from the frozen assessment baseline **`f4fbd7dbb1d1a894cc460689d0a01ddf5e29d854`**. Demonstration data only: no product feature, schema, migration, business rule or existing command was changed.

> **Everything here is SYNTHETIC.** Names, codes, barcodes, batches, prices and demand are invented for demonstration. No real company, brand, product or person is represented.

## 1. What it adds

`pnpm demo:populate` adds a second warehouse, **FC01 "Multi-category Fulfilment Centre (synthetic demo)"** (Asia/Kolkata, INR), to a running **local** demo application. It works only through the public API, signed in as FC01's own managers and workers, so every stock change goes through the ordinary commands, ledger, reservations, capacity checks and audit trail.

| Command | What it does |
|---|---|
| `pnpm demo:populate` | Adds or completes FC01 (new; coexists with everything below) |
| `pnpm demo:populate:labels` | Writes [docs/demo/rich-demo-labels.html](demo/rich-demo-labels.html): 293 printable Code 128 + QR labels |
| `pnpm demo`, `pnpm demo:setup`, `pnpm demo:walkthrough`, `pnpm demo:labels` | Unchanged; the assessment demo warehouse `DEMO` is not touched |

Code: [apps/api/scripts/rich-demo/](../apps/api/scripts/rich-demo/) — `catalog.ts` (fixture data), `plan.ts` (deterministic plan: deliveries, orders, capacities, history), `client.ts` (API client with deterministic idempotency keys), `populate.ts` (runner), `labels.ts`. Unit tests: [apps/api/tests/unit/rich-demo.test.ts](../apps/api/tests/unit/rich-demo.test.ts).

## 2. Running it

```bash
pnpm build
pnpm demo                 # terminal 1: resets ONLY the local *_demo database, loads DEMO, serves on DEMO_PORT
pnpm demo:populate        # terminal 2: adds FC01 (about 3½ minutes the first time, ~12 s afterwards)
```

Then sign in as **`fc.manager1`** (or `fc.manager2`) with `POPULATE_MANAGER_PASSWORD`, or a worker **`fc.worker01`–`fc.worker20`** with `POPULATE_WORKER_PASSWORD`. Both default to `SEED_MANAGER_PASSWORD` / `SEED_WORKER_PASSWORD` from `.env`. Passwords are never printed.

Optional settings:

| Variable | Default | Meaning |
|---|---|---|
| `DEMO_URL` / `DEMO_PORT` | `http://localhost:3200` | The running application. **Loopback only**: any other host is refused |
| `DEMO_DATABASE_URL` | (required) | The same local `*_demo` database the application uses; checked with the existing demo guard |
| `POPULATE_MANAGER_PASSWORD`, `POPULATE_WORKER_PASSWORD` | `SEED_*` | Passwords of the 22 new users (≥ 12 characters) |
| `DEMO_POPULATE_DATE` | business date | Fixture anchor date for expected dates, expiries and history (must not be after the business date). A re-run recovers the anchor from the first delivery |

### Safety on an existing demo database

- **Never** deletes, truncates, resets or replaces anything, and never writes to another warehouse. It refuses any non-loopback application and any database that is not a local `*_demo` one (`withDemoDatabases`, the same guard as `pnpm demo`).
- Users are created with the existing provisioning routine (`seedDemoData`) **only when missing**. An existing `fc.*` user is checked (single FC01 membership with the expected role) and never changed, so no password is reset. A mismatch stops the run before anything else.
- Before signing in, the runner reads FC01's id from the database and requires the application to report the same id, which proves both are the same database.
- Zones, locations and SKUs are matched by code. A different zone, type, capability set or tracking mode stops the run before any stock moves.
- Every command has a deterministic `Idempotency-Key` (fixture version, actor, step). A repeated run **replays** the stored results and applies nothing again. Finished deliveries and orders are skipped. Planning settings are written only while still at their initial version, and the synthetic history only while FC01 has none. Neither is ever overwritten.
- An interrupted run resumes where it stopped (tested, §6).
- It prints a target summary (application URL, database host/port/name, warehouse, users created or present, dates; **no credentials**) and a created/skipped/failed report per section. Any failure exits non-zero.

**Hosted execution is not authorized.** It has never been run against Railway or Supabase and its guards refuse it.

## 3. Mapping onto the supported model (no schema additions)

| Requested | How it is represented | Limitation |
|---|---|---|
| Product category | SKU code prefix (`GRO-`, `DAI-`, `PKG-`, `BEV-`, `ELE-`, `APP-`, `CHM-`, `PCR-`, `FSH-`, `HOM-`) | No category field or filter |
| Price and cost | `unitCost` (INR) | No selling-price field |
| Barcodes | One EAN-13 per SKU, GS1 restricted range prefix 29, valid check digit | — |
| Specialized storage | Free-form capabilities `CHILLED`, `CHEMICAL`, `SECURE`, `BULKY`; a SKU is accepted only where every capability it requires is offered (existing placement rule) | Labels only: **no** temperature, hazmat, security or weight-handling enforcement is claimed |
| Dispatch locations | `STAGING` type (zone DSP) | — |
| Reserve vs. forward pick | Logical groupings: zones RSV and FWD; fast movers have a FWD home (40 % of each receipt) and an RSV home (60 %) | No replenishment or pick-face behaviour on this baseline (that is the automation profile, §8) |
| Promotions | Seasonal patterns in the synthetic history plus four read-only forecast runs (§5) | No promotion persistence |
| Heavy goods | Zone HVY with `BULKY` and recorded weight limits (CLD too) | Weight limits are enforced generically by the existing capacity rule |

## 4. Contents (actual counts after a clean run)

| Entity | Target | Actual |
|---|---|---|
| Managers / workers | 2 / 20 | **2 / 20** |
| Categories / products | 10 / 74 | **10 / 74** (12 grocery, 8 dairy and chilled, 8 packaged food, 6 beverages, 10 electronics, 6 appliances, 6 household chemicals, 6 personal care, 6 fashion, 6 home and kitchen) |
| Zones / locations | 11 / 116 | **11 / 116**: receiving 6, quarantine 4, ambient reserve 20, forward pick 16, cold 12, chemical 8, electronics 12, heavy 8, fashion/general 12, packing 8, dispatch staging 10 |
| Lots | 150+ | **157** (receipt layers plus one adjustment layer) |
| Inbound / outbound orders | 30+ / 250+ | **35 / 260** |
| Tasks | 100+ | **1,667** (484 picks, 384 stage, 172 putaway, 166 pack, 160 receipt, 154 QC, 143 dispatch, 4 recovery). Pick and stage totals follow the application's own allocation and differed by one between two clean builds (485/385) |
| Demand history | 90 days | **91 days** (13 weeks), 961 weekly rows |
| Promotional examples | 4 | **4** |
| Stock | — | 9,761 units on hand = 10,497 in − 736 dispatched or adjusted out; 9,581 ACCEPTED, 150 PENDING_QC, 16 QC_HOLD, 8 REJECTED, 5 RESTRICTED, 1 DAMAGED; 6 unidentified units in exception custody |

Consistency checked in SQL after the run: every balance equals its ledger movements (0 of 1,317 differ), no negative balance, no balance reserved beyond its quantity, no location over its unit capacity, no storage location holding two SKUs.

## 5. Walkthrough guide

### Accounts and roles

| User | Name | Typical work in the data |
|---|---|---|
| `fc.manager1`, `fc.manager2` | Ananya Rao, Vikram Mehta | Managers: control tower, configuration, planning, exceptions |
| `fc.worker01`–`04` | Receiving | Receipts (PO-0030 in progress, PO-0031 and PO-0034 assigned) |
| `fc.worker05`–`07` | Quality check | QC (PO-0027: one assigned, one in progress) |
| `fc.worker08`–`10` | Putaway | PO-0028/0029 putaways (open, in progress, exception) |
| `fc.worker11`–`16` | Picking | Active picks, short picks, a cancellation recovery |
| `fc.worker17`–`18` | Packing | Six packs in progress |
| `fc.worker19`–`20` | Dispatch | **Immediately executable:** DISPATCH of SO-00141–00143 (OPEN) |

Some workers have no active task (for example `fc.worker01`, `fc.worker07`), so workloads vary.

### Inbound

| Delivery | State |
|---|---|
| PO-0001–0012 | Wave A opening stock: received, inspected, stored, **closed** |
| PO-0013–0024 | Wave B replenishment: received and stored, not closed |
| PO-0025 | **Short delivery**: 48 of 60 soda, remainder reported and closed short, order closed with a reason |
| PO-0026 | **QC discrepancy**: 72 cola: 48 accepted, 16 held, 8 rejected |
| PO-0027 | **Awaiting QC**: rice (QC assigned to `fc.worker05`), toor dal (QC in progress, `fc.worker06`) |
| PO-0028 | **Awaiting putaway**: sugar (putaway in progress, `fc.worker09`), oil (putaway **unassigned**) |
| PO-0029 | **Putaway exception** (soap, `fc.worker10`) and an assigned putaway not started (toothpaste, `fc.worker08`) |
| PO-0030 | **Receipt in progress** (10 of 30) and an **unidentified carton** (6 units) |
| PO-0031–0034 | **Pending**: chilled (assigned), electronics and appliances (unassigned), packaged food (receipt started) |
| PO-0035 | **Unexpected goods**: 5 T-shirts accepted as RESTRICTED, 3 jeans not accepted |

### Outbound (`SO-00001`–`SO-00260`, 1–4 lines, mixed categories)

| Orders | State |
|---|---|
| SO-00001–00140 | Dispatched |
| SO-00141–00143 | Staged, **DISPATCH task open** |
| SO-00144–00150 | Staged |
| SO-00151–00160 | Packed |
| SO-00161–00166 | Packing (PACK in progress) |
| SO-00167–00178 | Picking (picks done, open or in progress) |
| SO-00179–00180 | **Short pick** exception |
| SO-00181–00212 | Reserved |
| SO-00213–00240 | Open (not yet reserved) |
| SO-00241–00248 | **Held for shortage** (quantity above total stock) |
| SO-00249–00250 | Cancelled before picking |
| SO-00251–00252 | Cancelled after picking, goods **returned to their shelf** |
| SO-00253 | Cancelled after picking, goods recovered as **DAMAGED to quarantine** QRN-01 |
| SO-00254 | **Cancelling**: recovery task open |
| SO-00255–00260 | Released with **unassigned** picks |

### Storage and exceptions

- **Specialized storage:** chilled dairy only in CLD; chemicals in CHM; phones and accessories in ELC; appliances, 25 kg rice and 20 L water in HVY. Try a putaway of milk to an ambient location: it is refused (`INCOMPATIBLE_LOCATION`).
- **Utilization:** 5 empty, 7 lightly used, 70 partial and 6 near-capacity storage locations (FWD-A10 water, CLD-C08 butter, ELC-E06 keyboards, HVY-K04 kettles, GEN-G09 glasses, RSV-A10 mustard oil, CHM-H05 toilet cleaner). **Blocked:** CHM-H08 and CLD-C12 (empty).
- **Near expiry:** 15 batches with stock expire within 14 days (milk, curd, paneer, cream, yogurt, juice, biscuits, chips).
- **Exceptions:** 3 task discrepancies (2 short picks, 1 putaway), 1 resolved (the short receipt), unexpected goods 2, unidentified goods 1; a **loss** (3 leaking bleach bottles) and a **gain** (4 caps found in a cycle count) under Adjustments.

### Forecasting (Intelligence & planning → Demand evidence: Synthetic demo history)

Settings: lookback 28 days, horizon 14, uplift 0 %, near expiry 14 days, 7.5 productive hours, 20 workers, rates per hour receiving 120 / putaway 60 / picking 45 / packing 18, labour ₹260/h. The 91-day history contains:

- recurring grocery and dairy demand;
- weekend uplift for groceries and drinks, with a dip for other goods;
- festive season 15–28 days ago (+40 % grocery, packaged food, appliances, home);
- fashion clearance 43–56 days ago (×2.5);
- an electronics sale in the last 7 days (×3);
- summer beverages over the last 21 days (+40 %).

The four promotional examples are read-only report runs (the report accepts `lookbackDays` and `upliftPct` overrides). `pnpm demo:populate` prints them; values from the validation run:

| Example | Report query | Category history → 14-day forecast |
|---|---|---|
| Festive season uplift | `lookbackDays=28&upliftPct=30` | GRO 2,696 → 1,757 units, 3 SKUs short |
| Electronics sale | `lookbackDays=7&upliftPct=15` | ELE 505 → 1,166 units, 10 SKUs short |
| Fashion clearance | `lookbackDays=56` | FSH 1,035 → 260 units, 1 SKU short |
| Summer beverages | `lookbackDays=21&upliftPct=20` | BEV 1,772 → 1,420 units, 3 SKUs short |

In the browser the planning page offers only the history source; the overrides are API query parameters, or change lookback/uplift in the planning settings form.

### Camera scanning

Print [rich-demo-labels.html](demo/rich-demo-labels.html) (`pnpm demo:populate:labels`): every FC01 location, every product barcode and every fixture batch. As `fc.worker19`, open the DISPATCH task of SO-00141 and scan with the camera button.

## 6. Validation (actual results; details in [TEST_PLAN](TEST_PLAN.md#data-01--rich-demonstration-data-2026-12-16))

- Isolated Docker project `wms-rich-demo-data`: PostgreSQL 55581, demo 33851, browser tests 33852. Fresh local credentials, never committed.
- Clean run: 0 failed, 4,981 commands applied; only the 8 intended shortage orders answered HELD.
- **Repeat run:** 0 applied, 952 replayed; operations, movements, stock, tasks, orders and audit counts identical.
- **Interrupted run** (stopped after ~70 s, around SO-00041), then resumed: 0 failed. A third run applied 0.
- **Assessment demo preserved:** row checksums of all 19 DEMO warehouse tables plus the DEMO warehouse and its two users identical before and after populate, on both validation builds; `pnpm demo:walkthrough` passes afterwards.
- Screenshots: [docs/evidence/rich-demo-data/](evidence/rich-demo-data/) (control tower, 2D and 3D floor plan, locations, SKUs, inventory, inbound, orders, tasks, exceptions, planning with synthetic history and the demand table, adjustments, worker queue), captured by [tests/e2e/rich-demo-screens.ts](../tests/e2e/rich-demo-screens.ts).

## 7. Deviations and limitations

- **A separate warehouse instead of extending DEMO** (proposed D-058). A warehouse has one active synthetic history, and uploading a new one replaces it. Populating DEMO would have replaced the assessment's history, broken its walkthrough figures and mutated existing records.
- **Weekly history buckets.** One upload is limited to 1,000 rows, and 74 SKUs × 91 days would need 6,734. Each SKU has one row per week, dated on the week's last day, so lookbacks that are multiples of 7 are exact. The order count the report shows (`distinctOrders`) is understated (40 synthetic order keys), and daily weekday/weekend variation is visible only in weekly totals.
- **All operational events happen on the business date**, since the application stamps real time. Expected dates and expiries are spread around the anchor date, and the real-order history covers today only. The synthetic history provides the trend.
- **Capacities are derived from the stock plan**, so the near-capacity and empty states are deliberate.
- The floor plan shows the [large-plan notice](VISUAL_QA_REPORT.md) at this size; it is a known limitation of the visual interface, not of the data.
- Pick and stage task counts can differ by one or two between clean builds: they come from the application's allocation, not from the fixture.
- Fixture dates: `DEMO_POPULATE_DATE` sets the anchor. Changing it after a first run is ignored (the anchor is recovered), because it would change the commands and conflict with stored idempotency records.
- No defect in the application was found or changed.

## 8. Automation profile (§11)

Codex published and validated `codex/operational-automation-final` at **`17b0d2e`** (CI success; Codex report `docs/reviews/INT02_ACCEPTANCE_CODEX.md` on that branch). The automation profile is built on a separate branch, `claude/rich-demo-data-automation`, from that candidate; its own handoff records the result. This branch contains no automation code and does not depend on it.

## 9. Hosted prerequisites (not done; owner decision)

Running this against a hosted environment is **not authorized** and is refused by the loopback and `*_demo` guards. A hosted demo would need the owner to decide to do it, a separate disposable hosted database, a deliberate change of those guards reviewed independently, and a credential plan for 22 new accounts.

## Combined delivery update

The owner subsequently requested hosted FC01 command preparation. The combined branch adds explicit `demo:populate --existing-database` with POPULATE_URL, POPULATE_DATABASE_URL, exact POPULATE_CONFIRM and verified remote TLS; default guards and all reset tools remain unchanged. No hosted execution by Codex. [Owner commands](EXTENDED_DEMO_DEPLOY.md). The original local-only validation above remains historical.
