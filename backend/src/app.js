import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import session from 'express-session';
import { config } from './config.js';
import { createAuthRouter } from './routes/auth.js';
import { createRecipesRouter } from './routes/recipes.js';
import { createMemoryStore } from './store/memoryStore.js';
import { createRecipeImporter } from './recipeImport.js';
import { notFound, errorHandler } from './middleware/errors.js';

// `store` is the data-access layer. `sessionStore` is optional; when omitted,
// express-session uses its default MemoryStore (tests). Production/demo pass
// a SQLite session store so logins survive restarts. `importRecipe` reads recipes from
// links with Gemini; it is null (import turned off) when GEMINI_API_KEY isn't set.
export function createApp({ store = createMemoryStore(), sessionStore, importRecipe = createRecipeImporter() } = {}) {
  const app = express();

  // Render (and most hosts) terminate TLS upstream; needed for secure cookies.
  if (config.env === 'production') {
    app.set('trust proxy', 1);
  }

  app.use(express.json({ limit: '100kb' }));

  // Allow the frontend (dev server or same-origin production UI) to call the API with cookies.
  app.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', config.corsOrigin);
    res.set('Access-Control-Allow-Credentials', 'true');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.use(
    session({
      name: 'swapchef.sid',
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      ...(sessionStore ? { store: sessionStore } : {}),
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.env === 'production',
        maxAge: 1000 * 60 * 60 * 24 * 7,
      },
    }),
  );

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', createAuthRouter(store));
  app.use('/api/recipes', createRecipesRouter(store, { importRecipe }));

  // Production: serve the Vite build from the same origin as /api (Render one-service deploy).
  const dist = config.frontendDist;
  if (dist && existsSync(dist)) {
    app.use(express.static(dist, { index: false }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(dist, 'index.html'), (err) => {
        if (err) next(err);
      });
    });
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
