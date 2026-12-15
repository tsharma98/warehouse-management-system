import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  // Only development loads root .env, whose NODE_ENV must not change a production build.
  const env = command === 'serve'
    ? loadEnv(mode, fileURLToPath(new URL('../../', import.meta.url)), 'WMS_')
    : process.env;
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
      // Workspace packages resolve to their TypeScript sources.
      conditions: ['@wms/source', ...defaultClientConditions],
    },
    server: {
      port: Number(env.WMS_WEB_PORT || 5173),
      strictPort: true,
      // Same-origin to the browser; each worktree can point at its own Express API.
      proxy: { '/api': env.WMS_API_PROXY || 'http://localhost:3000' },
    },
  };
});
