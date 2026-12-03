import { existsSync } from 'node:fs';
import { createApp } from './app.js';
import { config } from './config.js';
import { initializeDatabase } from './store/database.js';
import { createSQLiteStore } from './store/sqliteStore.js';
import { createSqliteSessionStore } from './store/sqliteSessionStore.js';

const db = initializeDatabase();
const store = createSQLiteStore(db);
const sessionStore = createSqliteSessionStore(db);
const app = createApp({ store, sessionStore });

app.listen(config.port, () => {
  console.log(`Swap Chef API listening on http://localhost:${config.port}`);
  console.log(`SQLite database: ${config.databasePath}`);
  if (existsSync(config.frontendDist)) {
    console.log(`Serving frontend from ${config.frontendDist}`);
  } else {
    console.log('Frontend dist not found — API only (run frontend build for full UI).');
  }
});
