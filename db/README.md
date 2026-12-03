# Swap Chef Database

## Setup

The project uses SQLite with the `better-sqlite3` Node.js package.

From the backend directory, install dependencies:

```bash
npm ci
```

Initialize the database:

```bash
node --input-type=module -e "import { initializeDatabase } from './src/store/database.js'; initializeDatabase().close();"
```

This creates `db/swapchef.sqlite` and initializes the database schema.

## Database Tables

- `users`: User accounts and hashed passwords.
- `recipes`: Recipe metadata and ownership.
- `recipe_versions`: Individual recipe versions.
- `ingredients`: Ingredients associated with each version.
- `steps`: Ordered cooking instructions for each version.
- `forks`: Relationships between forked recipes and their exact parent versions.
- `sessions`: Persistent `express-session` rows so logins survive server restarts.

## Database Integrity

- Foreign key enforcement is enabled.
- Usernames and emails must be unique.
- Ingredient quantities must be positive.
- Preparation and cooking times cannot be negative.
- Forks reference a specific parent recipe version.

## Testing

From the backend directory, run:

```bash
npm test
```

## Current Status

SQLite stores users, recipes, versions, and sessions. Starting the backend runs `initializeDatabase()`, which applies `schema.sql` (`CREATE TABLE IF NOT EXISTS`), so existing `db/swapchef.sqlite` files pick up new tables automatically.

Generated SQLite database files are excluded from version control.
## Fork metadata snapshots and migration (Milestones 4–5)

Fork comparisons now preserve the parent's title, description, preparation time,
and cooking time **as they were when the fork was created**. These four fields
are saved in nullable columns on `forks`. The comparison endpoint uses the
snapshot, while the ingredient and step comparison continues to use the precise
parent version linked in `forks.parent_version`.

`initializeDatabase()` migrates existing SQLite databases automatically using
`ALTER TABLE` and backfills existing forks from the parent's **current** fields.
It does not drop tables or discard recipe, account, version, or session data.
The migration is repeatable. Once created, snapshots are not changed by later
parent edits. Metadata changes made *before* migration cannot be reconstructed;
preexisting forks use the parent's metadata at migration time as a baseline.

Keep a backup of the live database before deploying schema updates. For Render,
ensure `DATABASE_PATH` points to the persistent disk. This change does **not**
add delete, likes, servings-authoring, or a database drafts feature; those need
separate API/product decisions.
