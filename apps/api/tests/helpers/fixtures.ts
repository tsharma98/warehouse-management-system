import type { DataSource } from 'typeorm';
import { seedDemoData } from '../../src/db/seed.js';

/** Synthetic test-only credentials for the isolated test database. */
export const PASSWORDS = {
  manager: 'manager-test-password',
  worker: 'worker-test-password',
  otherManager: 'other-manager-test-password',
} as const;

export interface Fixtures {
  warehouseId: string;
  otherWarehouseId: string;
  managerId: string;
  workerId: string;
  otherManagerId: string;
}

/**
 * Two warehouses: DEMO (manager + worker) and OTHER (a manager with no DEMO membership).
 * Uses the production seed routine, so it also exercises seeding through the runtime role.
 */
export async function seedFixtures(runtime: DataSource): Promise<Fixtures> {
  const demo = await seedDemoData(runtime, {
    warehouse: { code: 'DEMO', name: 'Demo Warehouse', timezone: 'Asia/Kolkata', currency: 'INR' },
    users: [
      { username: 'manager', displayName: 'Test Manager', password: PASSWORDS.manager, role: 'MANAGER' },
      { username: 'worker', displayName: 'Test Worker', password: PASSWORDS.worker, role: 'WORKER' },
    ],
  });
  const other = await seedDemoData(runtime, {
    warehouse: { code: 'OTHER', name: 'Other Warehouse', timezone: 'UTC', currency: 'INR' },
    users: [
      { username: 'other-manager', displayName: 'Other Manager', password: PASSWORDS.otherManager, role: 'MANAGER' },
    ],
  });
  const idOf = (username: string) => {
    const user = [...demo.users, ...other.users].find((candidate) => candidate.username === username);
    if (!user) throw new Error(`fixture user ${username} missing`);
    return user.userId;
  };
  return {
    warehouseId: demo.warehouseId,
    otherWarehouseId: other.warehouseId,
    managerId: idOf('manager'),
    workerId: idOf('worker'),
    otherManagerId: idOf('other-manager'),
  };
}
