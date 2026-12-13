import path from 'node:path';
import express, { type Router } from 'express';

const HASHED_ASSET_MAX_AGE = '365d';

/**
 * Serves the built React app from the API origin. Hashed files under /assets are cached
 * immutably; extensionless GET/HEAD paths fall back to index.html for client-side routing.
 * Anything else (missing files, other methods) falls through to the JSON 404 handler.
 */
export function spaRouter(distDir: string): Router {
  const router = express.Router();
  const indexFile = path.join(distDir, 'index.html');

  router.use(
    '/assets',
    express.static(path.join(distDir, 'assets'), { index: false, immutable: true, maxAge: HASHED_ASSET_MAX_AGE }),
  );
  router.use(express.static(distDir, { index: false }));
  router.use((req, res, next) => {
    const lastSegment = req.path.split('/').pop() ?? '';
    if ((req.method !== 'GET' && req.method !== 'HEAD') || lastSegment.includes('.')) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  });
  return router;
}
