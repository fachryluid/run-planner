import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import dotenv from 'dotenv';
import { createApp } from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// .env in the current folder or the project root (one level above backend/). Real env vars win.
dotenv.config({ path: [path.resolve(process.cwd(), '.env'), path.resolve(here, '../../.env')], quiet: true });

const port = Number(process.env.PORT) || 8080;
const staticDir = process.env.STATIC_DIR ?? path.resolve(here, '../../frontend/dist');

const app = createApp({
  getApiKey: () => (process.env.ORS_API_KEY ?? '').trim(),
  staticDir,
  siteUrl: process.env.SITE_URL,
});

const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`run-planner listening on http://localhost:${info.port}`);
  if (!(process.env.ORS_API_KEY ?? '').trim()) {
    console.warn('ORS_API_KEY is empty: /api/route will answer "OpenRouteService API key is not set."');
  }
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
