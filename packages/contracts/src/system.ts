import { z } from 'zod';

export const healthResponseSchema = z.object({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const warehouseResponseSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  timezone: z.string(),
  currency: z.string(),
});
export type WarehouseResponse = z.infer<typeof warehouseResponseSchema>;
