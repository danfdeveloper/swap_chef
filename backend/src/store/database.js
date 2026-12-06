import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

const schemaPath = fileURLToPath(
    new URL('../../../db/schema.sql', import.meta.url)
);

export function initializeDatabase(path = config.databasePath) {
    const db = new Database(path);

    db.pragma('foreign_keys = ON');

    const schema = readFileSync(schemaPath, 'utf8');
    db.exec(schema);

    // CREATE TABLE IF NOT EXISTS does not add columns to an existing SQLite table.
    // Migrate old persistent databases in place, with no dropped rows or tables.
    const snapshotColumns = {
        parent_title_snapshot: 'TEXT',
        parent_description_snapshot: 'TEXT',
        parent_prep_minutes_snapshot: 'INTEGER',
        parent_cook_minutes_snapshot: 'INTEGER',
    };
    const migrate = db.transaction(() => {
        const current = new Set(db.pragma('table_info(forks)').map((column) => column.name));
        for (const [name, type] of Object.entries(snapshotColumns)) {
            if (!current.has(name)) db.exec(`ALTER TABLE forks ADD COLUMN ${name} ${type}`);
        }

        // Historical metadata was not recorded in older databases. Seed old fork
        // snapshots from the parent's CURRENT fields as the best available baseline.
        // This cannot reconstruct edits already made before this migration.
        db.exec(`
            UPDATE forks SET
                parent_title_snapshot = (SELECT title FROM recipes WHERE id = parent_recipe_id),
                parent_description_snapshot = (SELECT description FROM recipes WHERE id = parent_recipe_id),
                parent_prep_minutes_snapshot = (SELECT prep_minutes FROM recipes WHERE id = parent_recipe_id),
                parent_cook_minutes_snapshot = (SELECT cook_minutes FROM recipes WHERE id = parent_recipe_id)
            WHERE parent_title_snapshot IS NULL
        `);

        // Recipes published before visibility existed stay public.
        const recipeColumns = new Set(db.pragma('table_info(recipes)').map((column) => column.name));
        if (!recipeColumns.has('visibility')) {
            db.exec(`ALTER TABLE recipes ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public'
                CHECK(visibility IN ('public', 'private'))`);
        }
        if (!recipeColumns.has('deleted_at')) {
            db.exec('ALTER TABLE recipes ADD COLUMN deleted_at TEXT');
        }
    });
    migrate();

    return db;
}