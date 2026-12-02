import express from 'express';
import session from 'express-session';
import { config } from './config.js';
import { createAuthRouter } from './routes/auth.js';
import { createRecipesRouter } from './routes/recipes.js';
import { createMemoryStore } from './store/memoryStore.js';
import { notFound, errorHandler } from './middleware/errors.js';

// `store` is the data-access layer. `sessionStore` is optional; when omitted,
// express-session uses its default MemoryStore (tests). Production/demo pass
// a SQLite session store so logins survive restarts.
export function createApp({ store = createMemoryStore(), sessionStore } = {}) {
  const app = express();

  app.use(express.json({ limit: '100kb' }));

  // Allow the frontend dev server to call the API with cookies.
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
  app.use('/api/recipes', createRecipesRouter(store));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
