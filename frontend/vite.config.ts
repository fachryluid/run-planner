/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';

/**
 * index.html uses __SITE_URL__ for absolute URLs (canonical, og:url, og:image). In production the backend
 * fills it in per request; during `npm run dev` this fills it with the dev server's own origin.
 */
function devSiteUrl(): Plugin {
  let origin = 'http://localhost:5173';
  return {
    name: 'run-planner-dev-site-url',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        const address = server.httpServer?.address();
        if (address && typeof address === 'object') origin = `http://localhost:${address.port}`;
      });
    },
    transformIndexHtml: (html) => html.split('__SITE_URL__').join(origin),
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devSiteUrl()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8080' },
  },
  build: {
    chunkSizeWarningLimit: 1000,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
