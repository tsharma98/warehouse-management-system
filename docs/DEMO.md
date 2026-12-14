# Demo

All data is synthetic. The demo takes about ten minutes by hand.

## Start
Complete the first-run steps in the [README](../README.md), then:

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

## Prove it in one command
With `pnpm demo` running, open a second terminal:

```sh
pnpm demo:walkthrough
```

It performs the approved demonstration scenario through the API and checks every quantity. It works once per reset and uses up the delivery in step 1 below, so run `pnpm demo` again before a manual demo.

## Walk through it by hand

| # | Who | Do | See |
|---|---|---|---|
| 1 | Worker, phone-sized window | Open the PO-MILK-01 task and start it. Scan `RCV-01` and `MILK-1L`, enter batch `M1` and an expiry date in 10 days, quantity 45, confirm. Repeat with batch `M2` and an expiry date in 20 days, quantity 45. | 90 of 100 received, 10 remaining. A wrong scan is refused and changes nothing. |
| 2 | Manager | **Inbound** → PO-MILK-01: create inspections for both batches and assign them to the worker. | The tasks appear on the worker's phone. |
| 3 | Worker | For each batch, accept 40 and hold 5. | Held stock is visible but not available. |
| 4 | Manager | Create a putaway of M1 to `DRY-B1`, then to `COLD-A1`. Send M2 to `COLD-A2`. | The ambient location is refused; the cold ones are accepted. |
| 5 | Worker | Complete both putaways. | **Inventory**: 90 on hand, 80 available, 10 held. |
| 6 | Manager | **Orders** → **New order**: 30 `MILK-1L`, save, then **Allocate**. | All 30 come from M1, which expires first. |
| 7 | Manager | On the order page, choose the worker and the packing location, and release it. | A pick task is created. |
| 8 | Worker, then manager | Pick, pack, stage and dispatch. The manager creates each next task from the order. | On hand stays 90 until dispatch, then becomes 60 (50 available, 10 held). |
| 9 | Manager | Try **Allocate** on SO-DET-01. | It asks for 50 and only 28 are available, so nothing is reserved and the order shows why. |
| 10 | Manager | **Intelligence & planning**: choose "Synthetic demo history". | Milk forecast 84, shortage 34, staffing gap, loss value 291.50 and linked advice. |
| 11 | Manager | **Audit trail** and **Exceptions**. | Who did what and why, and an unidentified carton waiting for a decision. |

**Worth showing if time allows:**
- Turn the network off before a worker confirms. The screen keeps the exact request through a reload and offers **Retry same request**, which is applied once.
- Cancel an order after picking. It stays "cancelling" until the goods are scanned back to a shelf.

## On a hosted demo
`DEMO_URL=https://<app domain> pnpm demo:setup` fills a newly seeded warehouse. See [DEPLOYMENT.md](DEPLOYMENT.md) §4.
