import { AutoAssignment1797811200001 } from './1797811200001-AutoAssignment.js';
import { PlanIntel1797724800000 } from './1797724800000-PlanIntel.js';
import { FoundationSchema1797120000000 } from './1797120000000-FoundationSchema.js';
import { CommandKernel1797206400000 } from './1797206400000-CommandKernel.js';
import { InventoryCore1797292800000 } from './1797292800000-InventoryCore.js';
import { Inbound1797379200000 } from './1797379200000-Inbound.js';

import { ReserveAdjust1797465600000 } from './1797465600000-ReserveAdjust.js';

import { Outbound1797552000000 } from './1797552000000-Outbound.js';
import { Recovery1797638400000 } from './1797638400000-Recovery.js';
import { Replenishment1797897600000 } from './1797897600000-Replenishment.js';
import { WorkerSkills1797984000000 } from './1797984000000-WorkerSkills.js';

/** Explicit, ordered migration list (no glob loading, no synchronize). */
export const MIGRATIONS = [FoundationSchema1797120000000, CommandKernel1797206400000, InventoryCore1797292800000, Inbound1797379200000, ReserveAdjust1797465600000, Outbound1797552000000, Recovery1797638400000, PlanIntel1797724800000, AutoAssignment1797811200001, Replenishment1797897600000, WorkerSkills1797984000000];
