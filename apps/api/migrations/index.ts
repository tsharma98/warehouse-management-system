import { ReserveAdjust1797465600000 } from './1797465600000-ReserveAdjust.js';
import { FoundationSchema1797120000000 } from './1797120000000-FoundationSchema.js';
import { CommandKernel1797206400000 } from './1797206400000-CommandKernel.js';
import { InventoryCore1797292800000 } from './1797292800000-InventoryCore.js';

/** Explicit, ordered migration list (no glob loading, no synchronize). */
export const MIGRATIONS = [FoundationSchema1797120000000, CommandKernel1797206400000, InventoryCore1797292800000, ReserveAdjust1797465600000];
