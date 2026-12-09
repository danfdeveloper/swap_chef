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
  /** Google Gemini API key for recipe import. Import is turned off when it's missing. */
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  /** Gemini model for recipe import. gemini-2.0-flash was shut down on June 1, 2026. */
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.6-flash',
};

if (env === 'production' && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set in production');
}
