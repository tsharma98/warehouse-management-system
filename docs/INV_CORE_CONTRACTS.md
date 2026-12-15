# INV-CORE stable contracts

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

**Status:** **Frozen** shared contracts. The owner provisionally accepted [D-034](DECISIONS.md) on 2026-12-14, pending independent validation, and set the business policies in [D-035](DECISIONS.md) (accepted). The migration ownership in §10 is confirmed. INBOUND and RESERVE-ADJUST build on these contracts and do not change them. A change needs a new decision and owner approval. Design authority stays with [ARCHITECTURE](ARCHITECTURE.md) §2–§5 and D-019–D-028; this page records how INV-CORE implements them.

Task: [handoffs/INV_CORE_PROMPT.md](handoffs/INV_CORE_PROMPT.md). Test evidence: [TEST_PLAN](TEST_PLAN.md) §8.

## 1. Schema and relationships
Migration `apps/api/migrations/1797292800000-InventoryCore.ts`, schema `wms`. Every table has `warehouse_id`. Every reference is a composite FK `(x_id, warehouse_id)`, or `(x_id, lot_id)` where the lot fixes the warehouse, so no row can reference another warehouse's data.

| Table | Key columns | References |
|---|---|---|
| zones | code (unique per warehouse), name (unique, case-insensitive), version | warehouse |
| locations | code, type RECEIVING/QC/STORAGE/PACKING/STAGING/QUARANTINE, active, blocked, capabilities text[], unit_capacity, max_weight_g, x/y/z/width/height/depth numeric(9,3) m, aisle/rack/level, version | zone |
| skus | code, name, batch_tracked, expiry_tracked, required_capabilities text[], unit_weight_g (null = unknown), unit_cost numeric(18,4), active, version | warehouse |
| sku_identifiers | identifier, active; unique among active identifiers; never equal to a SKU code (trigger) | sku |
| lots | immutable layer: origin RECEIPT/IDENTIFICATION/ADJUSTMENT (D-035), batch_code, expiry_date (date), received_at (null only for an ADJUSTMENT of unknown age), discovered_at (ADJUSTMENT only), inbound_line_id (RECEIPT only, no FK yet), provenance_exception_id (IDENTIFICATION only), operation_id (deferred FK) | sku, exception, operation |
| inventory_balances | condition, commitment_id (null = no commitment), quantity ≥ 0, version (= movements applied); `UNIQUE NULLS NOT DISTINCT (location, lot, condition, commitment)`; identity immutable; rows never deleted | location, lot, commitment `(commitment_id, lot_id)` |
| inventory_movements | type, lot, quantity > 0, source/destination balance, task, exception, unit_cost_snapshot, operation (deferred FK), created_at; append-only | lot, balances `(balance_id, lot_id)`, task, exception, operation |
| commitments | order_line_id (no FK yet), source_balance_id, lot, q, s, f, d, h, r, replaces_commitment_id, operation_id (deferred FK), version | balance `(source_balance_id, lot_id)`, commitment, operation |
| tasks | type, status, assignee, sku, lot, source_balance, destination_location, commitment, exception, planned/confirmed/closed_short, started_at, version | sku, lot `(lot_id, sku_id)`, balance `(id, lot_id)`, location, commitment, exception |
| exceptions | type (format-checked label), status OPEN/RESOLVED, location, balance, task, observed jsonb, unidentified_quantity/identified/removed, generated unidentified_remaining, arrival_at, resolution, resolved_by/at, version | location, balance, task |

Runtime grants: SELECT/INSERT/UPDATE on zones, locations, skus, sku_identifiers, commitments, tasks and exceptions. SELECT/INSERT only on lots, inventory_movements and inventory_balances. No DELETE or TRUNCATE anywhere.

## 2. What the database guarantees
- **Stock changes only through the ledger.** A balance row is inserted empty (quantity 0, version 0, enforced by trigger). Inserting a movement runs `apply_inventory_movement` (SECURITY DEFINER), which moves the quantity between its endpoints and increments each endpoint's version. The runtime role cannot UPDATE balances, so the ledger projection equals the balances by construction, and `quantity >= 0` rejects any over-withdrawal (INV-01).
- **Movement shape.** External in (RECEIPT, ADJUSTMENT_GAIN, IDENTIFICATION) has a destination only. External out (DISPATCH, ADJUSTMENT_LOSS, REMOVAL) has a source only. Internal moves (QC, PUTAWAY, PICK, STAGE, RECOVERY, RESTRICTION) have two different endpoints. Both endpoints hold the movement's lot. IDENTIFICATION requires its exception, and only ADJUSTMENT_LOSS may carry a unit cost (≥ 0).
- **Receipt layers.** Tracking metadata must match the SKU; only an ADJUSTMENT layer of an expiry-controlled SKU may lack it (D-035). One SKU batch has one known expiry (trigger). Origin fixes provenance: IDENTIFICATION ⇔ an exception, ADJUSTMENT ⇔ a discovery time not after its verified receipt time, and only ADJUSTMENT may have an unknown receipt age. An IDENTIFICATION layer's `received_at` equals its exception's `arrival_at` exactly. Layers are append-only.
- **Intake provenance** (`check_intake_provenance`). RECEIPT adds only to a RECEIPT layer. IDENTIFICATION adds only to the layer of its own exception, into uncommitted RESTRICTED custody. ADJUSTMENT_GAIN may add to any layer.
- **Commitments.** Q > 0, buckets ≥ 0, Q = S+F+D+H+R. Identity and Q are immutable; rows are never deleted. A deferred constraint trigger checks at COMMIT that F equals the sum of balances whose `commitment_id` is the commitment (INV-05).
- **Tasks.** `confirmed + closed_short ≤ planned`; COMPLETED ⇒ remaining 0; OPEN ⇒ not started and nothing confirmed; IN_PROGRESS, EXCEPTION and COMPLETED need `started_at` and an assignee; PICK needs a commitment; a source balance needs its lot.
- **Exceptions.** Unidentified counters stay within the observed quantity, and an exception holding unidentified custody cannot be resolved.
- **History.** Lots, movements and commitments reference the command's operation through deferred FKs (D-033), checked at COMMIT.

## 3. Transactional primitives
`apps/api/src/modules/inventory/` and `apps/api/src/modules/catalog/`. Every function takes the kernel's `ctx` (or a subset of it), must be called inside a command (warehouse lock held), and writes only through `ctx.manager`. Business errors are `AppError`s with the codes below. Endpoint-shape and lot mismatches are programming errors.

| Function | Contract | Errors |
|---|---|---|
| `createReceiptLayer(ctx, { skuId, batchCode, expiryDate, receivedAt?, inboundLineId? })` | RECEIPT layer, one per receipt event. `receivedAt` defaults to `ctx.now` and is never in the future | 400 VALIDATION_FAILED (tracking), 409 TRACKING_CONFLICT, 404 |
| `createAdjustmentLayer(ctx, { skuId, batchCode, expiryDate, receivedAt: Date \| null, discoveredAt })` | ADJUSTMENT layer for an authorized positive adjustment (D-035). `receivedAt` only if verified, else null (never invented); `discoveredAt` ≤ now and ≥ `receivedAt`. An expiry-controlled SKU may omit unverified metadata: the layer stays MISSING_METADATA. Fill it with ADJUSTMENT_GAIN | 400, 409 TRACKING_CONFLICT, 404 |
| `identifyUnidentified(ctx, { exceptionId, skuId, batchCode, expiryDate, quantity })` | Manager identification (BP-14, clarification A, D-035), atomic in the calling command: IDENTIFICATION layer with the exception's original arrival time, IDENTIFICATION movement into uncommitted RESTRICTED custody at the exception's location, identified counter +quantity, audit `exception.identify`. Full BP-11 metadata required | 403 FORBIDDEN (not a manager), 404, 409 INVALID_TRANSITION (resolved), 409 INSUFFICIENT_STOCK (beyond remaining) |
| `ensureBalance(ctx, { locationId, lotId, condition, commitmentId })` | The balance with this identity, created empty if new | 404 |
| `addStock(ctx, { type: RECEIPT/ADJUSTMENT_GAIN/IDENTIFICATION, to, quantity, taskId?, exceptionId? })` | External intake into a balance | 404 |
| `removeStock(ctx, { type: DISPATCH/ADJUSTMENT_LOSS/REMOVAL, fromBalanceId, quantity, unitCostSnapshot?, taskId?, exceptionId? })` | External removal | 409 INSUFFICIENT_STOCK, 404 |
| `moveStock(ctx, { type: internal, fromBalanceId, to: { locationId, condition, commitmentId }, quantity, taskId?, exceptionId? })` | Move one layer to another location, condition or custody; conserves units and keeps the layer's age | 409 INSUFFICIENT_STOCK, 404 |
| `recordMovement(ctx, MovementInput)` | Low-level append used by the three functions above | as above |
| `createCommitment(ctx, { orderLineId, sourceBalanceId, quantity, replacesCommitmentId? })` | S on one eligible balance, within `available`; audited `commitment.create` | 409 INELIGIBLE_STOCK (with `reasons`), 409 INSUFFICIENT_STOCK, 404 |
| `shiftCommitment(ctx, { commitmentId, from, to, quantity })` | Moves units between buckets; audited `commitment.<from>-to-<to>` with before/after | 409 INVALID_TRANSITION |
| `assertSourceClaimable(ctx, { balanceId, quantity })` | Before creating a non-PICK task that takes from a balance: S + active claims + quantity ≤ quantity | 409 INSUFFICIENT_STOCK |
| `assertBackingWithinStock(ctx, balanceId)` | Post-condition after a stock, claim or S change: S + claims ≤ stock unless the balance is frozen | 409 INSUFFICIENT_STOCK |
| `assertPlacement(ctx, { locationId, skuId, quantity, mode: 'NEW_CLAIM' \| 'CONFIRM' })` | Destination check at task creation (NEW_CLAIM) and at confirmation (CONFIRM) | 409 LOCATION_UNAVAILABLE, INCOMPATIBLE_LOCATION, MIXED_SKU, CAPACITY_EXCEEDED, WEIGHT_EXCEEDED, WEIGHT_UNKNOWN |
| `findBalanceState`, `eligibleStock(db, warehouseId, skuId, businessDate)` | Derived state (reserved, claimed, available, eligibility reasons); eligible balances in FEFO/FIFO order | — |
| `locationLoad(db, warehouseId, locationId)` | Physical, unidentified and pending incoming units and grams (null when unknown) | — |
| `resolveLocationScan`, `resolveSkuScan`, `assertLocationScan`, `assertSkuScan`, `assertBatchScan` | Server-side scan verification, after trimming and upper-casing | 409 IDENTITY_MISMATCH |
| `commandHandler(runner, command, schema, target)`, `uuidParam` | Route glue: membership precheck, Idempotency-Key, payload validation, kernel run | 400, 401, 403, 404 |

## 4. Commitment semantics (D-020)
- S: storage-backed reservation of the source balance; no stock moves when reserving. F: physical custody in balances whose `commitment_id` is the commitment. D: deficit. H: dispatched. R: released.
- Allowed transitions: pick S→F, loss or expiry S→D and F→D, cancellation S→R and D→R, verified recovery F→R, dispatch F→H. Nothing returns to S; a replacement is a new commitment with `replacesCommitmentId`, and the old D→R happens in the same command.
- Every F change must be recorded in the same command as its movement: PICK into custody with S→F, DISPATCH removal with F→H, RECOVERY out of custody with F→R or F→D, ADJUSTMENT_LOSS with F→D. Otherwise COMMIT fails.
- `available = max(0, quantity − S − independent active claims)` on an eligible balance, else 0. Planning which balances to reserve (whole-order atomicity, FEFO/FIFO, repeated SKU lines) belongs to RESERVE-ADJUST.

## 5. Claims and placement (D-021)
- Claims are derived from tasks. Remaining = planned − confirmed − closed_short. OPEN, IN_PROGRESS and EXCEPTION retain claims; COMPLETED and CANCELLED release them.
- Destination claim: pending incoming units and weight at `destination_location_id`. Source claim: an independent claim on `source_balance_id` for every type except PICK, whose claim is the commitment's S (never subtracted twice).
- Effective occupancy = physical stock + unidentified custody + pending incoming. Weight uses current SKU unit weights. Where a weight limit is set, any unknown relevant weight, including unidentified goods, rejects the placement (fail closed).
- `NEW_CLAIM` adds the quantity; `CONFIRM` converts the task's own claim and adds nothing net, so a full location accepts it but one already over a limit does not. STORAGE holds one SKU, counting pending incoming, and unidentified goods count as another SKU.
- Master-data edits (BP-03) are refused only when they would newly invalidate stored or incoming stock: capacity, weight, capabilities, deactivation, type, tracking and unit weight.

## 6. Eligibility and expiry (BP-05–BP-07)
Eligible = ACCEPTED, in an active, unblocked STORAGE location whose capabilities include the SKU's requirements, no commitment, not expired, not frozen, mandatory metadata present. Each failure is reported as a reason: NOT_ACCEPTED, NOT_STORAGE, LOCATION_INACTIVE, LOCATION_BLOCKED, INCOMPATIBLE_LOCATION, COMMITTED_CUSTODY, EXPIRED, FROZEN, MISSING_METADATA.
- Expired: `expiry_date ≤ business date`, where the business date is the warehouse-local date of `ctx.now` for commands and of the read instant for queries.
- Frozen: the balance is referenced by an OPEN exception.
- Order: `expiry_date NULLS LAST, received_at NULLS LAST, discovered_at NULLS LAST, balance id`. This is FEFO for expiry-tracked SKUs and FIFO otherwise; unknown-age layers sort after known-age ones (within the same expiry for FEFO), then by discovery time (D-035).
- Reads compute expired and frozen state; they never convert anything.

## 7. Shared request/response contracts
`packages/contracts/src/catalog.ts`, `inventory.ts`, plus new codes in `errors.ts`. Codes and identifiers are trimmed and upper-cased. Quantities and grams are safe integers; money and metres are exact decimal strings. Updates are full replacements with `expectedVersion` (409 STALE_VERSION), and codes cannot change.

| Endpoint (`/api/v1/warehouses/:warehouseId`) | Role | Contract |
|---|---|---|
| `POST /zones`, `PUT /zones/:id` | manager, command | `createZoneSchema`, `updateZoneSchema` → `zoneSchema` |
| `POST /locations`, `PUT /locations/:id` | manager, command | `createLocationSchema`, `updateLocationSchema` → `locationSchema` (with `load`) |
| `POST /skus`, `PUT /skus/:id` | manager, command | `createSkuSchema`, `updateSkuSchema` → `skuSchema` |
| `GET /zones`, `/locations`, `/locations/:id`, `/skus`, `/skus/:id` | manager | list and DTO schemas, paged (`limit` ≤ 200) |
| `GET /inventory/summary`, `/inventory/balances`, `/inventory/movements`, `/lots` | manager | `inventorySummarySchema`, `balanceListSchema`, `movementListSchema`, `lotListSchema`; one REPEATABLE READ READ ONLY snapshot each |

DTOs added for D-035: `lotOriginSchema`; `lotSchema.origin` and `discoveredAt`; `receivedAt` nullable on `lotSchema` and `balanceSchema`; reasons LOCATION_BLOCKED and MISSING_METADATA.

Command names are `zone.create`, `zone.update`, `location.create`, `location.update`, `sku.create`, `sku.update`; audit entity types `zone`, `location`, `sku`, `commitment`, `exception`. There is no endpoint that edits stock. Physical quantities change only in workflow commands that call §3.

## 8. Invariant oracle
`apps/api/tests/helpers/inventory-oracle.ts`: `CORE_INVARIANTS`, `inventoryViolations(db, extra)` and `expectInventoryInvariants(db, extra)`. Run it after every mutating integration scenario. It checks:
- nonnegative balances;
- ledger projection = balances;
- version = movement count;
- movement shape;
- Q equation;
- F = custody;
- S backed by same-lot uncommitted storage;
- S + claims ≤ stock unless frozen;
- task remaining ≥ 0;
- capacity, weight (unknown fails closed) and STORAGE homogeneity, except at locations with an OPEN exception (explicit physical violation);
- identified counter = IDENTIFICATION movements;
- lot tracking (D-035 exception for expiry-controlled adjustment layers);
- D-035 provenance: identified layers keep the arrival time and enter RESTRICTED custody; receipts only into receipt layers;
- history rows reference an operation of the same warehouse.

Later slices pass their own checks (order-line equation, unique shipment, package snapshots) as `extra`.

## 9. Extension points
- **INBOUND** creates `inbound_orders` and `inbound_lines`, then adds the FK `lots (inbound_line_id, warehouse_id)`, plus a nullable `tasks.inbound_line_id` with an FK and its per-type task CHECKs.
- **RESERVE-ADJUST** creates `orders` and `order_lines`, then adds the FK `commitments (order_line_id, warehouse_id)`.
- New task references and per-type CHECKs are added by the slice that owns the task type. Generic columns stay as they are.
- Exception `type` labels are owned by the slice that creates them, for example `UNIDENTIFIED_GOODS` for INBOUND.
- New append-only history tables follow D-033: a deferred operation FK, runtime SELECT/INSERT, the `reject_history_mutation` trigger, and an entry in `infra/db/verify-provisioning.sql`.

## 10. Parallel INBOUND and RESERVE-ADJUST
Confirmed by the owner on 2026-12-14.

**Migration IDs.** INV-CORE uses `1797292800000`. INBOUND uses `1797379200000`–`1797465599999`. RESERVE-ADJUST uses `1797465600000`–`1797551999999`. Later slices take the next 86 400 000 ms block each: OUTBOUND `1797552000000`, RECOVERY `1797638400000`, PLAN-INTEL `1797724800000`.

TypeORM detects pending migrations by name, so either branch can merge first. Neither branch's migration may depend on the other's. Each appends one import and one entry to `apps/api/migrations/index.ts`, kept in timestamp order.

**Module ownership.**

| Owner | Owns | Must not edit |
|---|---|---|
| INV-CORE (frozen) | migration `1797292800000`, `modules/inventory/*`, `modules/catalog/*`, `contracts/{catalog,inventory}.ts`, `tests/helpers/inventory*.ts`, `features/{setup,inventory}` | — |
| INBOUND | `modules/inbound/*`, `modules/tasks/*` (generic assign/start/confirm/report-exception/close-short/cancel path), inbound exceptions and unknown-goods conversion, `contracts/{inbound,tasks}.ts`, worker task UI, `features/inbound` | INV-CORE files, `modules/orders/*` |
| RESERVE-ADJUST | `modules/orders/*`, `modules/adjustments/*` (mounted at `/inventory/adjustments`), `contracts/{orders,adjustments}.ts`, `features/{orders,adjustments}` | INV-CORE files, `modules/tasks/*`, `modules/inbound/*` |

**Expected one-line merges in shared files:**
- `contracts/src/index.ts` and `errors.ts`;
- `apps/api/src/app.ts` (router mount);
- `tests/helpers/database.ts` (truncate list);
- `tests/integration/migrations.int.test.ts` (table and grant lists);
- `infra/db/verify-provisioning.sql`;
- `apps/web/src/layouts/ManagerShell.tsx` (navigation and routes);
- docs.

**Test helpers.** `apps/api/tests/helpers/inventory.ts`:
- `FixedClock`;
- `signInActor`;
- `runTestCommand`;
- `catalogApi`;
- TEST-ONLY `placeStock`, which receives stock directly into a location, so RESERVE-ADJUST needs no INBOUND code;
- TEST-ONLY `insertTask`.

## 11. Owner policies (D-035) and what consuming slices must enforce
1. **Blocked locations** prohibit new putaway and new allocation. INV-CORE: `assertPlacement` refuses them (LOCATION_UNAVAILABLE), and their stock is ineligible (LOCATION_BLOCKED). Physical stock and commitments stay accountable: S is retained and reported as `reservedIneligible`. **Consumers:** do not start normal work from a blocked source. Affected commitments need controlled operational resolution through the owning slice (RESERVE-ADJUST revalidation or reallocation, OUTBOUND or RECOVERY).
2. **Unidentified goods** (BP-14, clarification A) stay restricted exception custody: counted in occupancy, unknown weight under BP-01, treated as another SKU in STORAGE, never allocated. **Consumers:** convert them only through `identifyUnidentified`, from a manager-only command. INBOUND owns the exception labels, the intake and removal commands, and their UI.
3. **Unknown-age positive adjustments** use `createAdjustmentLayer` + ADJUSTMENT_GAIN with the actual discovery time, never an invented receipt age. Expiry-controlled goods without verified mandatory metadata stay restricted (MISSING_METADATA). Eligible non-expiry-controlled unknown-age layers sort after known-age layers. **Consumers:** RESERVE-ADJUST owns the authorized adjustment command (reason, role, revalidation of affected commitments, FR-010).

Readings Claude Code applied where D-035 is silent, for the owner to confirm:
- The missing-metadata exception covers expiry-controlled SKUs only. A batch-tracked SKU without expiry control still needs its batch on every layer (BP-11).
- An expiry-controlled layer with verified expiry but unknown receipt age is eligible, and sorts after known-age layers with the same expiry.
- Identification requires full BP-11 metadata.
