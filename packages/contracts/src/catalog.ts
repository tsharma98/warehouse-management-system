import { z } from 'zod';

/**
 * Master data (FR-001, FR-023, FR-024; ARCHITECTURE §2). Codes and scan identifiers are stored
 * upper-case and compared exactly after trimming and upper-casing, so a keyboard-wedge scan and a
 * typed code resolve the same way. Quantities are integers; weights are integer grams (BP-02);
 * money and spatial metres are exact decimal strings (D-026).
 */

export const locationTypeSchema = z.enum(['RECEIVING', 'QC', 'STORAGE', 'PACKING', 'STAGING', 'QUARANTINE']);
export type LocationType = z.infer<typeof locationTypeSchema>;

const upperCode = (pattern: RegExp, message: string) =>
  z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(z.string().regex(pattern, message));

export const zoneCodeSchema = upperCode(/^[A-Z0-9][A-Z0-9_-]{0,31}$/, 'Use 1–32 letters, digits, _ or -.');
export const locationCodeSchema = upperCode(/^[A-Z0-9][A-Z0-9._-]{0,63}$/, 'Use 1–64 letters, digits, ., _ or -.');
export const skuCodeSchema = locationCodeSchema;
export const scanIdentifierSchema = upperCode(/^[A-Z0-9][A-Z0-9._/-]{0,63}$/, 'Use 1–64 letters, digits, ., _, / or -.');
export const batchCodeSchema = scanIdentifierSchema;

/** Storage capability tags (e.g. CHILLED, AMBIENT, CHEMICAL): illustrative software constraints only. */
export const capabilitySchema = upperCode(/^[A-Z][A-Z0-9_]{0,31}$/, 'Use an upper-case word such as CHILLED.');
/** A set of tags, returned sorted without duplicates. */
export const capabilitySetSchema = z
  .array(capabilitySchema)
  .max(16)
  .transform((tags) => [...new Set(tags)].sort());

const nameSchema = (max: number) => z.string().trim().min(1).max(max);

/** Positive whole number of units (task, command and capacity quantities). */
export const positiveQuantitySchema = z.int().min(1).max(2_147_483_647);
/** Integer grams; zero is a valid unit weight (BP-02). */
export const unitWeightGramsSchema = z.int().min(0).max(2_147_483_647);
export const maxWeightGramsSchema = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
/** Exact money: up to 14 integer and 4 fractional digits, numeric(18,4) (BP-27). */
export const moneySchema = z.string().trim().regex(/^\d{1,14}(\.\d{1,4})?$/, 'Use a decimal amount with at most 4 decimals.');
/** Metres with up to 3 decimals, numeric(9,3); may be negative for coordinates. */
export const metresSchema = z.string().trim().regex(/^-?\d{1,6}(\.\d{1,3})?$/, 'Use metres with at most 3 decimals.');
const positiveMetresSchema = metresSchema.refine((value) => Number(value) > 0, 'Must be greater than zero.');
const labelSchema = z.string().trim().min(1).max(32);

/**
 * Spatial metadata (FR-024, AT-24): optional, in metres; x/y horizontal floor axes, z vertical.
 * It never affects inventory, capacity or eligibility.
 */
export const spatialSchema = z.strictObject({
  x: metresSchema.nullable(),
  y: metresSchema.nullable(),
  z: metresSchema.nullable(),
  width: positiveMetresSchema.nullable(),
  height: positiveMetresSchema.nullable(),
  depth: positiveMetresSchema.nullable(),
  aisle: labelSchema.nullable(),
  rack: labelSchema.nullable(),
  level: labelSchema.nullable(),
});
export type Spatial = z.infer<typeof spatialSchema>;

export const EMPTY_SPATIAL: Spatial = {
  x: null,
  y: null,
  z: null,
  width: null,
  height: null,
  depth: null,
  aisle: null,
  rack: null,
  level: null,
};

/** Optimistic version of the row the editor saw; a mismatch is 409 STALE_VERSION (D-023). */
const expectedVersionSchema = z.int().min(1);

// ------------------------------------------------------------------ zones
export const createZoneSchema = z.strictObject({ code: zoneCodeSchema, name: nameSchema(120) });
export type CreateZoneRequest = z.infer<typeof createZoneSchema>;
export const updateZoneSchema = z.strictObject({ name: nameSchema(120), expectedVersion: expectedVersionSchema });
export type UpdateZoneRequest = z.infer<typeof updateZoneSchema>;

export const zoneSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  locationCount: z.int(),
  version: z.int(),
});
export type Zone = z.infer<typeof zoneSchema>;
export const zoneListSchema = z.object({ items: z.array(zoneSchema) });
export type ZoneList = z.infer<typeof zoneListSchema>;

// ------------------------------------------------------------------ locations
const locationConfigShape = {
  type: locationTypeSchema,
  blocked: z.boolean(),
  capabilities: capabilitySetSchema,
  unitCapacity: positiveQuantitySchema.nullable(),
  maxWeightG: maxWeightGramsSchema.nullable(),
  spatial: spatialSchema,
};

export const createLocationSchema = z.strictObject({
  zoneId: z.uuid(),
  code: locationCodeSchema,
  ...locationConfigShape,
});
export type CreateLocationRequest = z.infer<typeof createLocationSchema>;

/** Full replacement of the mutable configuration (code and zone are fixed after creation). */
export const updateLocationSchema = z.strictObject({
  ...locationConfigShape,
  active: z.boolean(),
  expectedVersion: expectedVersionSchema,
});
export type UpdateLocationRequest = z.infer<typeof updateLocationSchema>;

/**
 * Current load of a location (ARCHITECTURE §2 "Task-derived capacity and claims"). Effective
 * occupancy = physical SKU stock + unidentified custody + pending incoming task claims. Weight uses
 * each SKU's current unit weight; it is null (unknown, never zero) when any relevant weight is
 * unknown, including unidentified goods.
 */
export const locationLoadSchema = z.object({
  physicalUnits: z.int(),
  unidentifiedUnits: z.int(),
  pendingIncomingUnits: z.int(),
  effectiveUnits: z.int(),
  physicalWeightG: z.int().nullable(),
  pendingIncomingWeightG: z.int().nullable(),
  effectiveWeightG: z.int().nullable(),
  skuCount: z.int(),
});
export type LocationLoad = z.infer<typeof locationLoadSchema>;

export const locationSchema = z.object({
  id: z.uuid(),
  zoneId: z.uuid(),
  zoneCode: z.string(),
  code: z.string(),
  type: locationTypeSchema,
  active: z.boolean(),
  blocked: z.boolean(),
  capabilities: z.array(z.string()),
  unitCapacity: z.int().nullable(),
  maxWeightG: z.int().nullable(),
  spatial: spatialSchema,
  load: locationLoadSchema,
  version: z.int(),
});
export type Location = z.infer<typeof locationSchema>;

// ------------------------------------------------------------------ SKUs
const skuConfigShape = {
  name: nameSchema(200),
  batchTracked: z.boolean(),
  expiryTracked: z.boolean(),
  requiredCapabilities: capabilitySetSchema,
  unitWeightG: unitWeightGramsSchema.nullable(),
  unitCost: moneySchema.nullable(),
  /** Scan identifiers (barcodes) besides the SKU code; replaced as a set on update. */
  identifiers: z
    .array(scanIdentifierSchema)
    .max(20)
    .transform((values) => [...new Set(values)].sort()),
};

export const createSkuSchema = z.strictObject({ code: skuCodeSchema, ...skuConfigShape });
export type CreateSkuRequest = z.infer<typeof createSkuSchema>;
export const updateSkuSchema = z.strictObject({
  ...skuConfigShape,
  active: z.boolean(),
  expectedVersion: expectedVersionSchema,
});
export type UpdateSkuRequest = z.infer<typeof updateSkuSchema>;

export const skuSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  batchTracked: z.boolean(),
  expiryTracked: z.boolean(),
  requiredCapabilities: z.array(z.string()),
  unitWeightG: z.int().nullable(),
  unitCost: z.string().nullable(),
  identifiers: z.array(z.string()),
  active: z.boolean(),
  version: z.int(),
});
export type Sku = z.infer<typeof skuSchema>;

// ------------------------------------------------------------------ lists
export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export const pageSchema = z.object({ limit: z.int(), offset: z.int(), total: z.int() });
export type Page = z.infer<typeof pageSchema>;

const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

export const locationListQuerySchema = pageQuerySchema.extend({
  zoneId: z.uuid().optional(),
  type: locationTypeSchema.optional(),
  active: booleanQuery.optional(),
  q: z.string().trim().max(64).optional(),
});
export const locationListSchema = z.object({ items: z.array(locationSchema), page: pageSchema });
export type LocationList = z.infer<typeof locationListSchema>;

export const skuListQuerySchema = pageQuerySchema.extend({
  active: booleanQuery.optional(),
  q: z.string().trim().max(64).optional(),
});
export const skuListSchema = z.object({ items: z.array(skuSchema), page: pageSchema });
export type SkuList = z.infer<typeof skuListSchema>;
