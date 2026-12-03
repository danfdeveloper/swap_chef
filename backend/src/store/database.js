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

    return db;
}