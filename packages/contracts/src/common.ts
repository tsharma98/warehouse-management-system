import { z } from 'zod';

export const uuidSchema = z.uuid();

/**
 * Business dates (expiry, demand dates, local business date) are transported as
 * calendar strings `YYYY-MM-DD`, never as timestamps (ARCHITECTURE §2, D-026).
 */
export const isoDateSchema = z.iso.date();
export type IsoDate = z.infer<typeof isoDateSchema>;
