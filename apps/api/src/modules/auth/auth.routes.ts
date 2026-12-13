import { loginRequestSchema } from '@wms/contracts';
import { Router, type CookieOptions, type Response } from 'express';
import type { AppConfig } from '../../config.js';
import { authenticate } from '../../plugins/authenticate.js';
import { AppError } from '../../plugins/errors.js';
import { loginRateLimit } from '../../plugins/rate-limit.js';
import type { AuthService } from './auth.service.js';
import { isWellFormedSessionToken } from './session-token.js';

export function authRouter(auth: AuthService, config: AppConfig): Router {
  const router = Router();
  const { cookieName, secureCookie } = config.session;
  const baseCookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: secureCookie, path: '/' };

  const sessionCookie = (req: { cookies?: unknown }): string | null => {
    const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[cookieName];
    return isWellFormedSessionToken(value) ? value : null;
  };
  const clearSessionCookie = (res: Response) => res.clearCookie(cookieName, baseCookie);

  router.post('/login', loginRateLimit(config.loginRateLimit), async (req, res) => {
    const credentials = loginRequestSchema.parse(req.body);
    const session = await auth.login(credentials);
    if (!session) throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.');

    // A new sign-in replaces any session this browser already held.
    const previous = sessionCookie(req);
    if (previous) await auth.revokeSession(previous);

    res.cookie(cookieName, session.token, { ...baseCookie, expires: session.expiresAt });
    res.status(200).json(await auth.getMe(session.userId));
  });

  router.post('/logout', async (req, res) => {
    const token = sessionCookie(req);
    if (token) await auth.revokeSession(token);
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get('/me', authenticate(auth, cookieName), async (req, res) => {
    // authenticate guarantees req.auth.
    res.json(await auth.getMe(req.auth!.userId));
  });

  return router;
}
