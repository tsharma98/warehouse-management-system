import { z } from 'zod';

export const roleSchema = z.enum(['MANAGER', 'WORKER']);
export type Role = z.infer<typeof roleSchema>;

/**
 * Login input. Usernames are case-insensitive and stored lower-case; the password
 * length cap bounds hashing work without revealing any password policy.
 */
export const loginRequestSchema = z.strictObject({
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(1024),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const membershipSchema = z.object({
  warehouseId: z.uuid(),
  warehouseCode: z.string(),
  warehouseName: z.string(),
  role: roleSchema,
});
export type Membership = z.infer<typeof membershipSchema>;

/** Returned by `POST /auth/login` and `GET /auth/me`: the user and their active warehouse memberships. */
export const meResponseSchema = z.object({
  user: z.object({
    id: z.uuid(),
    username: z.string(),
    displayName: z.string(),
  }),
  memberships: z.array(membershipSchema),
});
export type MeResponse = z.infer<typeof meResponseSchema>;
