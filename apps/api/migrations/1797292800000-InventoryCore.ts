import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * INV-CORE: master data, immutable receipt layers, balances, the append-only movement ledger,
 * commitments, task-derived claims and quantity-bearing exception custody (ARCHITECTURE §2,
 * D-019–D-021, D-028 BP-01–BP-11, D-035 layer provenance and owner policies).
 *
 * Integrity is enforced in the database where one row or one reference can express it:
 * - Warehouse ownership: every table carries `warehouse_id`, and every reference is a composite
 *   foreign key `(x_id, warehouse_id)` (or `(x_id, lot_id)` where the lot fixes the warehouse), so a
 *   row can never point at another warehouse's location, lot, balance, commitment, task or exception.
 * - Balance identity is UNIQUE NULLS NOT DISTINCT (location, lot, condition, commitment) and
 *   immutable; zero rows are retained (no DELETE).
 * - Quantities change only through the ledger. The runtime role may INSERT balances (always at
 *   zero) but has no UPDATE on them: inserting a movement runs `apply_inventory_movement`
 *   (SECURITY DEFINER), which moves the quantity between the movement's endpoints in the same
 *   statement. `quantity >= 0` therefore rejects any over-withdrawal (INV-01) and the ledger
 *   projection equals the balances by construction.
 * - Movements and lots are append-only (runtime SELECT/INSERT plus the history trigger). Movements
 *   carry both endpoints on one lot (composite FKs), a positive quantity and the endpoint shape of
 *   their type. History rows reference the operation inserted last through deferred FKs (D-033).
 * - Commitments keep Q = S + F + D + H + R with nonnegative buckets and an immutable identity; a
 *   deferred constraint trigger checks at COMMIT that F equals the physical custody associated with
 *   the commitment (D-020).
 *
 * Cross-row business rules (eligibility, claims within stock, capacity/weight with pending
 * incoming) are enforced by the inventory primitives under the warehouse lock and checked by the
 * invariant oracle (tests/helpers/inventory-oracle.ts).
 *
 * Extension points for workflow migrations (see docs/INV_CORE_CONTRACTS.md §9):
 * - `lots.inbound_line_id` and `commitments.order_line_id` have no FK yet; INBOUND and
 *   RESERVE-ADJUST add them when they create `inbound_lines` and `order_lines`.
 * - Workflow-specific task references (inbound line, order) are added as new nullable columns by
 *   the owning slice, together with that slice's per-type task CHECKs.
 * - `exceptions.type` is a format-checked label; each slice owns the labels it creates.
 */

const STOCK_CONDITIONS = `('PENDING_QC', 'ACCEPTED', 'QC_HOLD', 'REJECTED', 'DAMAGED', 'RESTRICTED')`;

/** Capability tags: upper-case words joined by commas match one pattern (no function in the CHECK). */
const tagListCheck = (column: string) =>
  `cardinality(${column}) <= 16 AND array_position(${column}, NULL) IS NULL
   AND array_to_string(${column}, ',') ~ '^([A-Z][A-Z0-9_]{0,31}(,[A-Z][A-Z0-9_]{0,31})*)?$'`;

const NEW_TABLES = [
  'zones',
  'locations',
  'skus',
  'sku_identifiers',
  'lots',
  'inventory_balances',
  'commitments',
  'tasks',
  'exceptions',
  'inventory_movements',
];

const UP = [
  // ---------------------------------------------------------------- master data
  `CREATE TABLE wms.zones (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL REFERENCES wms.warehouses (id),
     code text NOT NULL,
     name text NOT NULL,
     version integer NOT NULL DEFAULT 1,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT zones_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT zones_code_uq UNIQUE (warehouse_id, code),
     CONSTRAINT zones_code_ck CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
     CONSTRAINT zones_name_ck CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
     CONSTRAINT zones_version_ck CHECK (version >= 1)
   )`,
  `CREATE UNIQUE INDEX zones_name_uq ON wms.zones (warehouse_id, lower(name))`,

  `CREATE TABLE wms.locations (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL,
     zone_id uuid NOT NULL,
     code text NOT NULL,
     type text NOT NULL,
     active boolean NOT NULL DEFAULT true,
     blocked boolean NOT NULL DEFAULT false,
     unit_capacity integer,
     max_weight_g bigint,
     capabilities text[] NOT NULL DEFAULT '{}',
     x numeric(9, 3),
     y numeric(9, 3),
     z numeric(9, 3),
     width numeric(9, 3),
     height numeric(9, 3),
     depth numeric(9, 3),
     aisle text,
     rack text,
     level text,
     version integer NOT NULL DEFAULT 1,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT locations_zone_fk FOREIGN KEY (zone_id, warehouse_id) REFERENCES wms.zones (id, warehouse_id),
     CONSTRAINT locations_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT locations_code_uq UNIQUE (warehouse_id, code),
     CONSTRAINT locations_code_ck CHECK (code ~ '^[A-Z0-9][A-Z0-9._-]{0,63}$'),
     CONSTRAINT locations_type_ck CHECK (type IN ('RECEIVING', 'QC', 'STORAGE', 'PACKING', 'STAGING', 'QUARANTINE')),
     CONSTRAINT locations_unit_capacity_ck CHECK (unit_capacity IS NULL OR unit_capacity > 0),
     CONSTRAINT locations_max_weight_ck CHECK (max_weight_g IS NULL OR max_weight_g BETWEEN 1 AND 9007199254740991),
     CONSTRAINT locations_capabilities_ck CHECK (${tagListCheck('capabilities')}),
     CONSTRAINT locations_dimensions_ck CHECK (
       (width IS NULL OR width > 0) AND (height IS NULL OR height > 0) AND (depth IS NULL OR depth > 0)),
     CONSTRAINT locations_labels_ck CHECK (
       (aisle IS NULL OR (aisle = btrim(aisle) AND char_length(aisle) BETWEEN 1 AND 32)) AND
       (rack IS NULL OR (rack = btrim(rack) AND char_length(rack) BETWEEN 1 AND 32)) AND
       (level IS NULL OR (level = btrim(level) AND char_length(level) BETWEEN 1 AND 32))),
     CONSTRAINT locations_version_ck CHECK (version >= 1)
   )`,
  `CREATE INDEX locations_zone_idx ON wms.locations (zone_id)`,

  `CREATE TABLE wms.skus (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL REFERENCES wms.warehouses (id),
     code text NOT NULL,
     name text NOT NULL,
     batch_tracked boolean NOT NULL,
     expiry_tracked boolean NOT NULL,
     required_capabilities text[] NOT NULL DEFAULT '{}',
     unit_weight_g integer,
     unit_cost numeric(18, 4),
     active boolean NOT NULL DEFAULT true,
     version integer NOT NULL DEFAULT 1,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT skus_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT skus_code_uq UNIQUE (warehouse_id, code),
     CONSTRAINT skus_code_ck CHECK (code ~ '^[A-Z0-9][A-Z0-9._-]{0,63}$'),
     CONSTRAINT skus_name_ck CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 200),
     CONSTRAINT skus_required_capabilities_ck CHECK (${tagListCheck('required_capabilities')}),
     CONSTRAINT skus_unit_weight_ck CHECK (unit_weight_g IS NULL OR unit_weight_g >= 0),
     CONSTRAINT skus_unit_cost_ck CHECK (unit_cost IS NULL OR unit_cost >= 0),
     CONSTRAINT skus_version_ck CHECK (version >= 1)
   )`,

  // Scan identifiers (barcodes). Unique among active identifiers in the warehouse; a trigger keeps
  // them distinct from SKU codes so a scan never resolves to two SKUs.
  `CREATE TABLE wms.sku_identifiers (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL,
     sku_id uuid NOT NULL,
     identifier text NOT NULL,
     active boolean NOT NULL DEFAULT true,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT sku_identifiers_sku_fk FOREIGN KEY (sku_id, warehouse_id) REFERENCES wms.skus (id, warehouse_id),
     CONSTRAINT sku_identifiers_sku_identifier_uq UNIQUE (sku_id, identifier),
     CONSTRAINT sku_identifiers_identifier_ck CHECK (identifier ~ '^[A-Z0-9][A-Z0-9._/-]{0,63}$')
   )`,
  `CREATE UNIQUE INDEX sku_identifiers_active_uq ON wms.sku_identifiers (warehouse_id, identifier) WHERE active`,

  // ---------------------------------------------------------------- receipt layers
  // Provenance (D-035): RECEIPT (an actual receipt event), IDENTIFICATION (converted unidentified
  // goods, keeping the exception's original arrival time) or ADJUSTMENT (an authorized positive
  // adjustment, with its actual discovery time). Only an ADJUSTMENT layer may have an unknown
  // receipt age (received_at NULL); no layer ever gets an invented one.
  `CREATE TABLE wms.lots (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL,
     sku_id uuid NOT NULL,
     origin text NOT NULL,
     batch_code text,
     expiry_date date,
     received_at timestamptz,
     discovered_at timestamptz,
     inbound_line_id uuid,
     provenance_exception_id uuid,
     operation_id uuid NOT NULL,
     created_at timestamptz NOT NULL,
     CONSTRAINT lots_sku_fk FOREIGN KEY (sku_id, warehouse_id) REFERENCES wms.skus (id, warehouse_id),
     CONSTRAINT lots_operation_fk FOREIGN KEY (operation_id) REFERENCES wms.operations (id)
       DEFERRABLE INITIALLY DEFERRED,
     CONSTRAINT lots_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT lots_id_sku_uq UNIQUE (id, sku_id),
     CONSTRAINT lots_batch_code_ck CHECK (batch_code IS NULL OR batch_code ~ '^[A-Z0-9][A-Z0-9._/-]{0,63}$'),
     CONSTRAINT lots_origin_ck CHECK (origin IN ('RECEIPT', 'IDENTIFICATION', 'ADJUSTMENT')),
     CONSTRAINT lots_provenance_ck CHECK (
       (origin = 'IDENTIFICATION') = (provenance_exception_id IS NOT NULL)
       AND (origin = 'ADJUSTMENT') = (discovered_at IS NOT NULL)
       AND (inbound_line_id IS NULL OR origin = 'RECEIPT')
       AND (received_at IS NOT NULL OR origin = 'ADJUSTMENT')
       AND (received_at IS NULL OR discovered_at IS NULL OR received_at <= discovered_at))
   )`,
  `CREATE INDEX lots_sku_fefo_idx ON wms.lots (sku_id, expiry_date, received_at)`,
  `CREATE INDEX lots_sku_batch_idx ON wms.lots (sku_id, batch_code) WHERE batch_code IS NOT NULL`,
  `CREATE INDEX lots_operation_idx ON wms.lots (operation_id)`,

  // ---------------------------------------------------------------- balances and commitments
  `CREATE TABLE wms.inventory_balances (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL,
     location_id uuid NOT NULL,
     lot_id uuid NOT NULL,
     condition text NOT NULL,
     commitment_id uuid,
     quantity integer NOT NULL DEFAULT 0,
     version integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT inventory_balances_location_fk FOREIGN KEY (location_id, warehouse_id)
       REFERENCES wms.locations (id, warehouse_id),
     CONSTRAINT inventory_balances_lot_fk FOREIGN KEY (lot_id, warehouse_id) REFERENCES wms.lots (id, warehouse_id),
     CONSTRAINT inventory_balances_identity_uq UNIQUE NULLS NOT DISTINCT (location_id, lot_id, condition, commitment_id),
     CONSTRAINT inventory_balances_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT inventory_balances_id_lot_uq UNIQUE (id, lot_id),
     CONSTRAINT inventory_balances_condition_ck CHECK (condition IN ${STOCK_CONDITIONS}),
     CONSTRAINT inventory_balances_quantity_ck CHECK (quantity >= 0),
     CONSTRAINT inventory_balances_version_ck CHECK (version >= 0)
   )`,
  `CREATE INDEX inventory_balances_lot_idx ON wms.inventory_balances (lot_id)`,
  `CREATE INDEX inventory_balances_commitment_idx ON wms.inventory_balances (commitment_id) WHERE commitment_id IS NOT NULL`,

  `CREATE TABLE wms.commitments (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL,
     order_line_id uuid NOT NULL,
     source_balance_id uuid NOT NULL,
     lot_id uuid NOT NULL,
     q integer NOT NULL,
     s integer NOT NULL,
     f integer NOT NULL DEFAULT 0,
     d integer NOT NULL DEFAULT 0,
     h integer NOT NULL DEFAULT 0,
     r integer NOT NULL DEFAULT 0,
     replaces_commitment_id uuid,
     operation_id uuid NOT NULL,
     version integer NOT NULL DEFAULT 1,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT commitments_lot_fk FOREIGN KEY (lot_id, warehouse_id) REFERENCES wms.lots (id, warehouse_id),
     CONSTRAINT commitments_source_balance_fk FOREIGN KEY (source_balance_id, lot_id)
       REFERENCES wms.inventory_balances (id, lot_id),
     CONSTRAINT commitments_replaces_fk FOREIGN KEY (replaces_commitment_id, warehouse_id)
       REFERENCES wms.commitments (id, warehouse_id),
     CONSTRAINT commitments_operation_fk FOREIGN KEY (operation_id) REFERENCES wms.operations (id)
       DEFERRABLE INITIALLY DEFERRED,
     CONSTRAINT commitments_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT commitments_id_lot_uq UNIQUE (id, lot_id),
     CONSTRAINT commitments_q_ck CHECK (q > 0),
     CONSTRAINT commitments_buckets_ck CHECK (s >= 0 AND f >= 0 AND d >= 0 AND h >= 0 AND r >= 0),
     CONSTRAINT commitments_equation_ck CHECK (q = s + f + d + h + r),
     CONSTRAINT commitments_replaces_ck CHECK (replaces_commitment_id IS DISTINCT FROM id),
     CONSTRAINT commitments_version_ck CHECK (version >= 1)
   )`,
  `CREATE INDEX commitments_source_balance_idx ON wms.commitments (source_balance_id)`,
  `CREATE INDEX commitments_order_line_idx ON wms.commitments (order_line_id)`,
  `CREATE INDEX commitments_replaces_idx ON wms.commitments (replaces_commitment_id) WHERE replaces_commitment_id IS NOT NULL`,
  `CREATE INDEX commitments_lot_idx ON wms.commitments (lot_id)`,
  // Fulfilment custody: a balance associated with a commitment holds stock of that commitment's lot.
  `ALTER TABLE wms.inventory_balances ADD CONSTRAINT inventory_balances_commitment_fk
     FOREIGN KEY (commitment_id, lot_id) REFERENCES wms.commitments (id, lot_id)`,

  // ---------------------------------------------------------------- task-derived claims
  `CREATE TABLE wms.tasks (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL REFERENCES wms.warehouses (id),
     type text NOT NULL,
     status text NOT NULL DEFAULT 'OPEN',
     assignee_user_id uuid REFERENCES wms.users (id),
     sku_id uuid,
     lot_id uuid,
     source_balance_id uuid,
     destination_location_id uuid,
     commitment_id uuid,
     exception_id uuid,
     planned integer NOT NULL,
     confirmed integer NOT NULL DEFAULT 0,
     closed_short integer NOT NULL DEFAULT 0,
     started_at timestamptz,
     version integer NOT NULL DEFAULT 1,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT tasks_sku_fk FOREIGN KEY (sku_id, warehouse_id) REFERENCES wms.skus (id, warehouse_id),
     CONSTRAINT tasks_lot_fk FOREIGN KEY (lot_id, sku_id) REFERENCES wms.lots (id, sku_id),
     CONSTRAINT tasks_source_balance_fk FOREIGN KEY (source_balance_id, lot_id) REFERENCES wms.inventory_balances (id, lot_id),
     CONSTRAINT tasks_destination_fk FOREIGN KEY (destination_location_id, warehouse_id)
       REFERENCES wms.locations (id, warehouse_id),
     CONSTRAINT tasks_commitment_fk FOREIGN KEY (commitment_id, warehouse_id) REFERENCES wms.commitments (id, warehouse_id),
     CONSTRAINT tasks_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT tasks_type_ck CHECK (type IN ('RECEIPT', 'QC', 'PUTAWAY', 'PICK', 'PACK', 'STAGE', 'DISPATCH', 'RECOVERY')),
     CONSTRAINT tasks_status_ck CHECK (status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION', 'COMPLETED', 'CANCELLED')),
     CONSTRAINT tasks_quantities_ck CHECK (
       planned > 0 AND confirmed >= 0 AND closed_short >= 0 AND confirmed + closed_short <= planned),
     CONSTRAINT tasks_completed_ck CHECK (status <> 'COMPLETED' OR confirmed + closed_short = planned),
     CONSTRAINT tasks_open_ck CHECK (status <> 'OPEN' OR (started_at IS NULL AND confirmed = 0 AND closed_short = 0)),
     CONSTRAINT tasks_started_ck CHECK (
       status NOT IN ('IN_PROGRESS', 'EXCEPTION', 'COMPLETED') OR (started_at IS NOT NULL AND assignee_user_id IS NOT NULL)),
     CONSTRAINT tasks_sku_required_ck CHECK (
       (lot_id IS NULL OR sku_id IS NOT NULL) AND (destination_location_id IS NULL OR sku_id IS NOT NULL)),
     CONSTRAINT tasks_source_lot_ck CHECK (source_balance_id IS NULL OR lot_id IS NOT NULL),
     CONSTRAINT tasks_pick_commitment_ck CHECK (type <> 'PICK' OR commitment_id IS NOT NULL),
     CONSTRAINT tasks_version_ck CHECK (version >= 1)
   )`,
  `CREATE INDEX tasks_source_active_idx ON wms.tasks (source_balance_id)
     WHERE source_balance_id IS NOT NULL AND status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION')`,
  `CREATE INDEX tasks_destination_active_idx ON wms.tasks (destination_location_id)
     WHERE destination_location_id IS NOT NULL AND status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION')`,
  `CREATE INDEX tasks_assignee_active_idx ON wms.tasks (assignee_user_id)
     WHERE status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION')`,
  `CREATE INDEX tasks_commitment_idx ON wms.tasks (commitment_id) WHERE commitment_id IS NOT NULL`,

  // ---------------------------------------------------------------- exceptions and unidentified custody
  `CREATE TABLE wms.exceptions (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL REFERENCES wms.warehouses (id),
     type text NOT NULL,
     status text NOT NULL DEFAULT 'OPEN',
     location_id uuid,
     balance_id uuid,
     task_id uuid,
     observed jsonb,
     unidentified_quantity integer,
     unidentified_identified integer NOT NULL DEFAULT 0,
     unidentified_removed integer NOT NULL DEFAULT 0,
     unidentified_remaining integer GENERATED ALWAYS AS
       (unidentified_quantity - unidentified_identified - unidentified_removed) STORED,
     arrival_at timestamptz,
     resolution jsonb,
     resolved_by_user_id uuid REFERENCES wms.users (id),
     resolved_at timestamptz,
     version integer NOT NULL DEFAULT 1,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT exceptions_location_fk FOREIGN KEY (location_id, warehouse_id) REFERENCES wms.locations (id, warehouse_id),
     CONSTRAINT exceptions_balance_fk FOREIGN KEY (balance_id, warehouse_id)
       REFERENCES wms.inventory_balances (id, warehouse_id),
     CONSTRAINT exceptions_task_fk FOREIGN KEY (task_id, warehouse_id) REFERENCES wms.tasks (id, warehouse_id),
     CONSTRAINT exceptions_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT exceptions_type_ck CHECK (type ~ '^[A-Z][A-Z0-9_]{2,39}$'),
     CONSTRAINT exceptions_status_ck CHECK (status IN ('OPEN', 'RESOLVED')),
     CONSTRAINT exceptions_resolved_ck CHECK (
       (status = 'RESOLVED') = (resolved_at IS NOT NULL) AND (resolved_at IS NULL) = (resolved_by_user_id IS NULL)),
     CONSTRAINT exceptions_unidentified_ck CHECK (
       unidentified_identified >= 0 AND unidentified_removed >= 0 AND
       (unidentified_quantity IS NULL AND unidentified_identified = 0 AND unidentified_removed = 0
        OR unidentified_quantity > 0 AND unidentified_identified + unidentified_removed <= unidentified_quantity
           AND location_id IS NOT NULL AND arrival_at IS NOT NULL)),
     -- Unidentified custody is never silently dropped: an exception holding some cannot be resolved.
     CONSTRAINT exceptions_resolved_custody_ck CHECK (status = 'OPEN' OR coalesce(unidentified_remaining, 0) = 0),
     CONSTRAINT exceptions_version_ck CHECK (version >= 1)
   )`,
  `CREATE INDEX exceptions_location_idx ON wms.exceptions (location_id) WHERE location_id IS NOT NULL`,
  `CREATE INDEX exceptions_open_balance_idx ON wms.exceptions (balance_id) WHERE balance_id IS NOT NULL AND status = 'OPEN'`,
  `CREATE INDEX exceptions_task_idx ON wms.exceptions (task_id) WHERE task_id IS NOT NULL`,
  `ALTER TABLE wms.tasks ADD CONSTRAINT tasks_exception_fk
     FOREIGN KEY (exception_id, warehouse_id) REFERENCES wms.exceptions (id, warehouse_id)`,
  `CREATE INDEX tasks_exception_idx ON wms.tasks (exception_id) WHERE exception_id IS NOT NULL`,
  `ALTER TABLE wms.lots ADD CONSTRAINT lots_provenance_exception_fk
     FOREIGN KEY (provenance_exception_id, warehouse_id) REFERENCES wms.exceptions (id, warehouse_id)`,

  // ---------------------------------------------------------------- ledger
  `CREATE TABLE wms.inventory_movements (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL,
     operation_id uuid NOT NULL,
     type text NOT NULL,
     lot_id uuid NOT NULL,
     quantity integer NOT NULL,
     source_balance_id uuid,
     destination_balance_id uuid,
     task_id uuid,
     exception_id uuid,
     unit_cost_snapshot numeric(18, 4),
     created_at timestamptz NOT NULL,
     CONSTRAINT inventory_movements_operation_fk FOREIGN KEY (operation_id) REFERENCES wms.operations (id)
       DEFERRABLE INITIALLY DEFERRED,
     CONSTRAINT inventory_movements_lot_fk FOREIGN KEY (lot_id, warehouse_id) REFERENCES wms.lots (id, warehouse_id),
     CONSTRAINT inventory_movements_source_fk FOREIGN KEY (source_balance_id, lot_id)
       REFERENCES wms.inventory_balances (id, lot_id),
     CONSTRAINT inventory_movements_destination_fk FOREIGN KEY (destination_balance_id, lot_id)
       REFERENCES wms.inventory_balances (id, lot_id),
     CONSTRAINT inventory_movements_task_fk FOREIGN KEY (task_id, warehouse_id) REFERENCES wms.tasks (id, warehouse_id),
     CONSTRAINT inventory_movements_exception_fk FOREIGN KEY (exception_id, warehouse_id)
       REFERENCES wms.exceptions (id, warehouse_id),
     CONSTRAINT inventory_movements_type_ck CHECK (type IN (
       'RECEIPT', 'ADJUSTMENT_GAIN', 'IDENTIFICATION',
       'DISPATCH', 'ADJUSTMENT_LOSS', 'REMOVAL',
       'QC', 'PUTAWAY', 'PICK', 'STAGE', 'RECOVERY', 'RESTRICTION')),
     CONSTRAINT inventory_movements_quantity_ck CHECK (quantity > 0),
     -- External intake has only a destination, external removal only a source, internal moves both.
     CONSTRAINT inventory_movements_endpoints_ck CHECK (CASE
       WHEN type IN ('RECEIPT', 'ADJUSTMENT_GAIN', 'IDENTIFICATION')
         THEN source_balance_id IS NULL AND destination_balance_id IS NOT NULL
       WHEN type IN ('DISPATCH', 'ADJUSTMENT_LOSS', 'REMOVAL')
         THEN source_balance_id IS NOT NULL AND destination_balance_id IS NULL
       ELSE source_balance_id IS NOT NULL AND destination_balance_id IS NOT NULL
            AND source_balance_id <> destination_balance_id
     END),
     CONSTRAINT inventory_movements_identification_ck CHECK (type <> 'IDENTIFICATION' OR exception_id IS NOT NULL),
     CONSTRAINT inventory_movements_cost_ck CHECK (
       unit_cost_snapshot IS NULL OR (type = 'ADJUSTMENT_LOSS' AND unit_cost_snapshot >= 0))
   )`,
  `CREATE INDEX inventory_movements_source_idx ON wms.inventory_movements (source_balance_id) WHERE source_balance_id IS NOT NULL`,
  `CREATE INDEX inventory_movements_destination_idx ON wms.inventory_movements (destination_balance_id)
     WHERE destination_balance_id IS NOT NULL`,
  `CREATE INDEX inventory_movements_operation_idx ON wms.inventory_movements (operation_id)`,
  `CREATE INDEX inventory_movements_lot_idx ON wms.inventory_movements (lot_id)`,
  `CREATE INDEX inventory_movements_recent_idx ON wms.inventory_movements (warehouse_id, created_at DESC, id DESC)`,
  `CREATE INDEX inventory_movements_task_idx ON wms.inventory_movements (task_id) WHERE task_id IS NOT NULL`,
  `CREATE INDEX inventory_movements_exception_idx ON wms.inventory_movements (exception_id) WHERE exception_id IS NOT NULL`,

  // ---------------------------------------------------------------- triggers
  // The only writer of balance quantities. Runs as the table owner because the runtime role has no
  // UPDATE on balances; the CHECK (quantity >= 0) rejects a withdrawal larger than the balance.
  `CREATE FUNCTION wms.apply_inventory_movement() RETURNS trigger
     LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
   BEGIN
     IF NEW.source_balance_id IS NOT NULL THEN
       UPDATE wms.inventory_balances
          SET quantity = quantity - NEW.quantity, version = version + 1, updated_at = NEW.created_at
        WHERE id = NEW.source_balance_id;
     END IF;
     IF NEW.destination_balance_id IS NOT NULL THEN
       UPDATE wms.inventory_balances
          SET quantity = quantity + NEW.quantity, version = version + 1, updated_at = NEW.created_at
        WHERE id = NEW.destination_balance_id;
     END IF;
     RETURN NULL;
   END $$`,
  `CREATE TRIGGER inventory_movements_apply AFTER INSERT ON wms.inventory_movements
     FOR EACH ROW EXECUTE FUNCTION wms.apply_inventory_movement()`,
  `CREATE TRIGGER inventory_movements_append_only BEFORE UPDATE OR DELETE ON wms.inventory_movements
     FOR EACH ROW EXECUTE FUNCTION wms.reject_history_mutation()`,
  `CREATE TRIGGER lots_append_only BEFORE UPDATE OR DELETE ON wms.lots
     FOR EACH ROW EXECUTE FUNCTION wms.reject_history_mutation()`,

  // Intake keeps provenance distinct (D-035): a RECEIPT adds only to a receipt layer, an
  // IDENTIFICATION only to the layer created for its own exception and only into uncommitted
  // RESTRICTED custody (ARCHITECTURE §3). An ADJUSTMENT_GAIN may add to any layer (verified
  // provenance); unknown-age gains need an ADJUSTMENT layer, the only kind without a receipt age.
  `CREATE FUNCTION wms.check_intake_provenance() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     lot record;
     destination record;
   BEGIN
     SELECT origin, provenance_exception_id INTO lot FROM wms.lots WHERE id = NEW.lot_id;
     IF NOT (NEW.type = 'ADJUSTMENT_GAIN'
             OR NEW.type = 'RECEIPT' AND lot.origin = 'RECEIPT'
             OR NEW.type = 'IDENTIFICATION' AND lot.origin = 'IDENTIFICATION'
                AND lot.provenance_exception_id = NEW.exception_id) THEN
       RAISE EXCEPTION '% cannot add stock to % layer %', NEW.type, lot.origin, NEW.lot_id
         USING ERRCODE = 'check_violation';
     END IF;
     IF NEW.type = 'IDENTIFICATION' THEN
       SELECT condition, commitment_id INTO destination FROM wms.inventory_balances WHERE id = NEW.destination_balance_id;
       IF destination.condition <> 'RESTRICTED' OR destination.commitment_id IS NOT NULL THEN
         RAISE EXCEPTION 'identified goods enter uncommitted RESTRICTED custody' USING ERRCODE = 'check_violation';
       END IF;
     END IF;
     RETURN NEW;
   END $$`,
  `CREATE TRIGGER inventory_movements_intake BEFORE INSERT ON wms.inventory_movements
     FOR EACH ROW WHEN (NEW.type IN ('RECEIPT', 'ADJUSTMENT_GAIN', 'IDENTIFICATION'))
     EXECUTE FUNCTION wms.check_intake_provenance()`,

  // A balance starts empty, its identity never changes and zero rows are kept: only the ledger
  // trigger moves quantity, so stock cannot appear without a movement.
  `CREATE FUNCTION wms.guard_inventory_balance() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_OP = 'INSERT' THEN
       IF NEW.quantity <> 0 OR NEW.version <> 0 THEN
         RAISE EXCEPTION 'wms.inventory_balances rows start empty: quantity changes only through movements'
           USING ERRCODE = 'check_violation';
       END IF;
       RETURN NEW;
     END IF;
     IF TG_OP = 'DELETE' THEN
       RAISE EXCEPTION 'wms.inventory_balances rows are retained: DELETE is not permitted'
         USING ERRCODE = 'restrict_violation';
     END IF;
     IF (NEW.id, NEW.warehouse_id, NEW.location_id, NEW.lot_id, NEW.condition, NEW.created_at)
          IS DISTINCT FROM (OLD.id, OLD.warehouse_id, OLD.location_id, OLD.lot_id, OLD.condition, OLD.created_at)
        OR NEW.commitment_id IS DISTINCT FROM OLD.commitment_id THEN
       RAISE EXCEPTION 'wms.inventory_balances identity is immutable' USING ERRCODE = 'restrict_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `CREATE TRIGGER inventory_balances_guard BEFORE INSERT OR UPDATE OR DELETE ON wms.inventory_balances
     FOR EACH ROW EXECUTE FUNCTION wms.guard_inventory_balance()`,

  `CREATE FUNCTION wms.guard_commitment() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_OP = 'DELETE' THEN
       RAISE EXCEPTION 'wms.commitments rows are retained: DELETE is not permitted' USING ERRCODE = 'restrict_violation';
     END IF;
     IF (NEW.id, NEW.warehouse_id, NEW.order_line_id, NEW.source_balance_id, NEW.lot_id, NEW.q, NEW.operation_id, NEW.created_at)
          IS DISTINCT FROM (OLD.id, OLD.warehouse_id, OLD.order_line_id, OLD.source_balance_id, OLD.lot_id, OLD.q, OLD.operation_id, OLD.created_at)
        OR NEW.replaces_commitment_id IS DISTINCT FROM OLD.replaces_commitment_id THEN
       RAISE EXCEPTION 'wms.commitments identity and Q are immutable' USING ERRCODE = 'restrict_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `CREATE TRIGGER commitments_guard BEFORE UPDATE OR DELETE ON wms.commitments
     FOR EACH ROW EXECUTE FUNCTION wms.guard_commitment()`,

  // D-020: F equals the physical custody associated with the commitment, checked at COMMIT so a
  // command can record the movement and the bucket change in either order.
  `CREATE FUNCTION wms.check_commitment_custody() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     target uuid;
     fulfilment integer;
     custody bigint;
   BEGIN
     -- Field references are resolved at run time, so read only the fields this table has.
     IF TG_TABLE_NAME = 'commitments' THEN
       target := NEW.id;
     ELSE
       target := NEW.commitment_id;
     END IF;
     IF target IS NULL THEN RETURN NULL; END IF;
     SELECT f INTO fulfilment FROM wms.commitments WHERE id = target;
     SELECT coalesce(sum(quantity), 0) INTO custody FROM wms.inventory_balances WHERE commitment_id = target;
     IF fulfilment IS DISTINCT FROM custody THEN
       RAISE EXCEPTION 'commitment %: F = % but associated custody = %', target, fulfilment, custody
         USING ERRCODE = 'check_violation';
     END IF;
     RETURN NULL;
   END $$`,
  `CREATE CONSTRAINT TRIGGER commitments_custody AFTER INSERT OR UPDATE ON wms.commitments
     DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION wms.check_commitment_custody()`,
  `CREATE CONSTRAINT TRIGGER inventory_balances_custody AFTER INSERT OR UPDATE ON wms.inventory_balances
     DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION wms.check_commitment_custody()`,

  // BP-11: tracking metadata as the SKU requires; one expiry per SKU batch. D-035: only an
  // ADJUSTMENT layer of an expiry-controlled SKU may lack mandatory metadata (it stays ineligible:
  // MISSING_METADATA). An IDENTIFICATION layer keeps its exception's original arrival time.
  `CREATE FUNCTION wms.check_lot_tracking() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     sku record;
   BEGIN
     SELECT batch_tracked, expiry_tracked INTO sku FROM wms.skus WHERE id = NEW.sku_id;
     IF (NOT sku.batch_tracked AND NEW.batch_code IS NOT NULL) OR (NOT sku.expiry_tracked AND NEW.expiry_date IS NOT NULL) THEN
       RAISE EXCEPTION 'lot tracking metadata does not match SKU %', NEW.sku_id USING ERRCODE = 'check_violation';
     END IF;
     IF ((sku.batch_tracked AND NEW.batch_code IS NULL) OR (sku.expiry_tracked AND NEW.expiry_date IS NULL))
        AND NOT (NEW.origin = 'ADJUSTMENT' AND sku.expiry_tracked) THEN
       RAISE EXCEPTION 'lot of SKU % lacks mandatory tracking metadata', NEW.sku_id USING ERRCODE = 'check_violation';
     END IF;
     IF NEW.batch_code IS NOT NULL AND NEW.expiry_date IS NOT NULL AND EXISTS (
          SELECT FROM wms.lots
           WHERE sku_id = NEW.sku_id AND batch_code = NEW.batch_code AND expiry_date <> NEW.expiry_date) THEN
       RAISE EXCEPTION 'batch % of SKU % already has a different expiry', NEW.batch_code, NEW.sku_id
         USING ERRCODE = 'check_violation';
     END IF;
     IF NEW.origin = 'IDENTIFICATION' AND NOT EXISTS (
          SELECT FROM wms.exceptions
           WHERE id = NEW.provenance_exception_id AND warehouse_id = NEW.warehouse_id
             AND unidentified_quantity IS NOT NULL AND arrival_at = NEW.received_at) THEN
       RAISE EXCEPTION 'identified layer must keep the original arrival time of unidentified-custody exception %',
         NEW.provenance_exception_id USING ERRCODE = 'check_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `CREATE TRIGGER lots_tracking BEFORE INSERT ON wms.lots FOR EACH ROW EXECUTE FUNCTION wms.check_lot_tracking()`,

  // A scanned code resolves to at most one SKU: active identifiers never equal a SKU code.
  `CREATE FUNCTION wms.reject_ambiguous_sku_code() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_TABLE_NAME = 'skus' THEN
       IF EXISTS (SELECT FROM wms.sku_identifiers
                   WHERE warehouse_id = NEW.warehouse_id AND identifier = NEW.code AND active) THEN
         RAISE EXCEPTION 'SKU code % is already a scan identifier', NEW.code USING ERRCODE = 'unique_violation';
       END IF;
     ELSIF NEW.active AND EXISTS (SELECT FROM wms.skus WHERE warehouse_id = NEW.warehouse_id AND code = NEW.identifier) THEN
       RAISE EXCEPTION 'identifier % is already a SKU code', NEW.identifier USING ERRCODE = 'unique_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `CREATE TRIGGER skus_scan_code BEFORE INSERT OR UPDATE OF code, warehouse_id ON wms.skus
     FOR EACH ROW EXECUTE FUNCTION wms.reject_ambiguous_sku_code()`,
  `CREATE TRIGGER sku_identifiers_scan_code BEFORE INSERT OR UPDATE ON wms.sku_identifiers
     FOR EACH ROW EXECUTE FUNCTION wms.reject_ambiguous_sku_code()`,

  // Trigger functions need no EXECUTE grant to fire; keep them off PUBLIC (verify-provisioning.sql).
  `REVOKE ALL ON FUNCTION wms.apply_inventory_movement(), wms.check_intake_provenance(), wms.guard_inventory_balance(),
     wms.guard_commitment(), wms.check_commitment_custody(), wms.check_lot_tracking(), wms.reject_ambiguous_sku_code()
     FROM PUBLIC`,

  // ---------------------------------------------------------------- runtime grants
  `GRANT SELECT, INSERT, UPDATE ON wms.zones, wms.locations, wms.skus, wms.sku_identifiers,
     wms.commitments, wms.tasks, wms.exceptions TO wms_runtime`,
  // Balances: rows are created at zero; quantities change only through the ledger trigger.
  `GRANT SELECT, INSERT ON wms.inventory_balances TO wms_runtime`,
  `GRANT SELECT, INSERT ON wms.lots, wms.inventory_movements TO wms_runtime`,

  `DO $$
   DECLARE api_role text;
   BEGIN
     FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
       IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
         EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA wms FROM %I', api_role);
         EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA wms FROM %I', api_role);
       END IF;
     END LOOP;
   END $$`,
];

const DOWN = [
  `DROP TABLE wms.inventory_movements`,
  `ALTER TABLE wms.lots DROP CONSTRAINT lots_provenance_exception_fk`,
  `ALTER TABLE wms.tasks DROP CONSTRAINT tasks_exception_fk`,
  `DROP TABLE wms.exceptions`,
  `DROP TABLE wms.tasks`,
  `ALTER TABLE wms.inventory_balances DROP CONSTRAINT inventory_balances_commitment_fk`,
  `DROP TABLE wms.commitments`,
  `DROP TABLE wms.inventory_balances`,
  `DROP TABLE wms.lots`,
  `DROP TABLE wms.sku_identifiers`,
  `DROP TABLE wms.skus`,
  `DROP TABLE wms.locations`,
  `DROP TABLE wms.zones`,
  `DROP FUNCTION wms.apply_inventory_movement()`,
  `DROP FUNCTION wms.check_intake_provenance()`,
  `DROP FUNCTION wms.guard_inventory_balance()`,
  `DROP FUNCTION wms.guard_commitment()`,
  `DROP FUNCTION wms.check_commitment_custody()`,
  `DROP FUNCTION wms.check_lot_tracking()`,
  `DROP FUNCTION wms.reject_ambiguous_sku_code()`,
];

export class InventoryCore1797292800000 implements MigrationInterface {
  name = 'InventoryCore1797292800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const statement of UP) await queryRunner.query(statement);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const statement of DOWN) await queryRunner.query(statement);
  }
}

/** Tables created by this migration (used by tests that enumerate the schema). */
export const INVENTORY_CORE_TABLES = NEW_TABLES;
