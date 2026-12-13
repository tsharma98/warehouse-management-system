import type { Role } from '@wms/contracts';
import type { AuthenticatedUser } from '../modules/auth/auth.service.js';

declare global {
  namespace Express {
    interface Request {
      /** Set for every request by the request-id middleware. */
      requestId: string;
      /** Set by `authenticate` once a valid session is resolved. */
      auth?: AuthenticatedUser;
      /** Set by `requireWarehouseRole` for warehouse-scoped routes. */
      warehouseAccess?: { warehouseId: string; role: Role };
    }
  }
}
