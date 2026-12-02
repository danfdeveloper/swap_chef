import { fileURLToPath } from 'node:url';

// Load backend/.env if present (works on Node 20.12+ without extra packages).
try {
  process.loadEnvFile();
} catch {
  // No .env file — defaults below are fine for local development.
}

const env = process.env.NODE_ENV ?? 'development';

const defaultDatabasePath = fileURLToPath(
  new URL('../../db/swapchef.sqlite', import.meta.url),
);
const defaultFrontendDist = fileURLToPath(
  new URL('../../frontend/dist', import.meta.url),
);

export const config = {
  env,
  port: Number(process.env.PORT ?? 3000),
  sessionSecret: process.env.SESSION_SECRET ?? 'dev-only-secret-change-me',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS ?? 10),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  /** SQLite file path. On Render, point this at a persistent disk mount. */
  databasePath: process.env.DATABASE_PATH ?? defaultDatabasePath,
  /** Built Vite app. Served by Express in production when the folder exists. */
  frontendDist: process.env.FRONTEND_DIST ?? defaultFrontendDist,
};

if (env === 'production' && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set in production');
}
