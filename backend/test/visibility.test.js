import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import request from 'supertest';
import { initializeDatabase } from '../src/store/database.js';
import { createSQLiteStore } from '../src/store/sqliteStore.js';
import { bothStores, loggedInAgent, sampleRecipe } from './helpers.js';

const privateRecipe = () => ({ ...sampleRecipe(), title: 'Secret Cookies', visibility: 'private' });
const titles = (res) => res.body.recipes.map((r) => r.title);

bothStores('visibility: recipes are public unless published as private', async (app) => {
  const { agent } = await loggedInAgent(app, 'alice');
  const res = await agent.post('/api/recipes').send(sampleRecipe());
  assert.equal(res.status, 201);
  assert.equal(res.body.recipe.visibility, 'public');
  assert.equal((await request(app).get('/api/recipes/1')).body.recipe.visibility, 'public');
});

bothStores('visibility: private recipes are left out of browse except for their author', async (app) => {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  const { agent: bob } = await loggedInAgent(app, 'bob');
  await alice.post('/api/recipes').send(sampleRecipe());
  const created = await alice.post('/api/recipes').send(privateRecipe());
  assert.equal(created.body.recipe.visibility, 'private');

  assert.deepEqual(titles(await request(app).get('/api/recipes')), ['Classic Cookies']);
  assert.deepEqual(titles(await bob.get('/api/recipes')), ['Classic Cookies']);
  const own = await alice.get('/api/recipes');
  assert.deepEqual(titles(own), ['Secret Cookies', 'Classic Cookies']);
  assert.deepEqual(own.body.recipes.map((r) => r.visibility), ['private', 'public']);
});

bothStores('visibility: only the author can open, compare, trace, fork, or edit a private recipe', async (app) => {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  const { agent: bob } = await loggedInAgent(app, 'bob');
  await alice.post('/api/recipes').send(privateRecipe());

  for (const viewer of [request(app), bob]) {
    for (const url of ['/api/recipes/1', '/api/recipes/1?version=1', '/api/recipes/1/diff', '/api/recipes/1/lineage']) {
      const res = await viewer.get(url);
      assert.equal(res.status, 403, url);
      assert.equal(res.body.error.message, 'This recipe is private');
    }
  }
  assert.equal((await bob.post('/api/recipes/1/forks').send({})).status, 403);
  assert.equal((await bob.put('/api/recipes/1').send({ title: 'Mine now' })).status, 403);

  assert.equal((await alice.get('/api/recipes/1')).status, 200);
  assert.equal((await alice.get('/api/recipes/1/lineage')).status, 200);
  // The author gets the normal "original recipe" answer, not a privacy error.
  assert.equal((await alice.get('/api/recipes/1/diff')).status, 400);
});

bothStores('visibility: the author can switch it on edit without creating a new version', async (app) => {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  await alice.post('/api/recipes').send(sampleRecipe());

  const hidden = await alice.put('/api/recipes/1').send({ visibility: 'private' });
  assert.equal(hidden.status, 200);
  assert.equal(hidden.body.recipe.visibility, 'private');
  assert.equal(hidden.body.recipe.version, 1);
  assert.equal((await request(app).get('/api/recipes/1')).status, 403);

  // Re-saving the whole form with a new visibility also works.
  const shown = await alice.put('/api/recipes/1').send({ ...sampleRecipe(), visibility: 'public' });
  assert.equal(shown.body.recipe.visibility, 'public');
  assert.equal(shown.body.recipe.versions.length, 1);
  assert.equal((await request(app).get('/api/recipes/1')).status, 200);
});

bothStores('visibility: values other than public and private are rejected', async (app) => {
  const { agent } = await loggedInAgent(app, 'alice');
  const bad = await agent.post('/api/recipes').send({ ...sampleRecipe(), visibility: 'friends' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.details[0].field, 'visibility');
  await agent.post('/api/recipes').send(sampleRecipe());
  assert.equal((await agent.put('/api/recipes/1').send({ visibility: 'hidden' })).status, 400);
});

bothStores('visibility: a fork starts with its parent\'s visibility', async (app) => {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  const { agent: bob } = await loggedInAgent(app, 'bob');
  await alice.post('/api/recipes').send(sampleRecipe());
  await alice.post('/api/recipes').send(privateRecipe());

  assert.equal((await bob.post('/api/recipes/1/forks').send({})).body.recipe.visibility, 'public');
  // Forking your own private recipe doesn't publish a copy of it.
  assert.equal((await alice.post('/api/recipes/2/forks').send({})).body.recipe.visibility, 'private');
});

bothStores('visibility: a private parent is hidden in a public fork\'s detail and lineage', async (app) => {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  const { agent: bob } = await loggedInAgent(app, 'bob');
  await alice.post('/api/recipes').send(sampleRecipe());
  await bob.post('/api/recipes/1/forks').send({ version: 1 });
  await alice.put('/api/recipes/1').send({ visibility: 'private' });

  const detail = await bob.get('/api/recipes/2');
  assert.deepEqual(detail.body.recipe.parent, { recipeId: 1, version: 1, title: null, private: true });
  const lineage = await request(app).get('/api/recipes/2/lineage');
  assert.deepEqual(lineage.body.lineage.ancestors, [
    { id: 1, title: null, author: null, private: true, version: 1 },
  ]);
  // The fork already holds a copy of what it was forked from, so its diff still works.
  assert.equal((await request(app).get('/api/recipes/2/diff')).status, 200);

  // The parent's author still sees everything.
  assert.equal((await alice.get('/api/recipes/2')).body.recipe.parent.title, 'Classic Cookies');
  assert.equal((await alice.get('/api/recipes/2/lineage')).body.lineage.ancestors[0].title, 'Classic Cookies');
});

bothStores('visibility: private forks are left out of fork lists and counts for other users', async (app) => {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  const { agent: bob } = await loggedInAgent(app, 'bob');
  await alice.post('/api/recipes').send(sampleRecipe());
  await bob.post('/api/recipes/1/forks').send({});
  await bob.put('/api/recipes/2').send({ visibility: 'private' });

  for (const viewer of [request(app), alice]) {
    assert.equal((await viewer.get('/api/recipes/1')).body.recipe.forkCount, 0);
    assert.deepEqual((await viewer.get('/api/recipes/1/lineage')).body.lineage.forks, []);
    const browse = await viewer.get('/api/recipes');
    assert.deepEqual(browse.body.recipes.map((r) => [r.id, r.forkCount]), [[1, 0]]);
  }
  assert.equal((await bob.get('/api/recipes/1')).body.recipe.forkCount, 1);
  assert.deepEqual((await bob.get('/api/recipes/1/lineage')).body.lineage.forks.map((f) => f.id), [2]);
});

test('upgrade: an existing database gets the visibility and deleted_at columns, and its recipes stay public', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'swapchef-'));
  const file = path.join(dir, 'old.sqlite');
  try {
    // Build a database with the schema as it was before visibility and deletion existed.
    const schemaPath = fileURLToPath(new URL('../../db/schema.sql', import.meta.url));
    const oldSchema = readFileSync(schemaPath, 'utf8').replace(/^.*(visibility|deleted_at).*\n/gm, '');
    assert.doesNotMatch(oldSchema, /visibility|deleted_at/);
    const old = new Database(file);
    old.exec(oldSchema);
    old.prepare(`INSERT INTO users (username, email, password_hash, created_at) VALUES ('alice', 'a@x.com', 'h', 't')`).run();
    old.prepare(`INSERT INTO recipes (author_id, title, description, prep_minutes, cook_minutes, created_at, updated_at)
                 VALUES (1, 'Old Cookies', '', 1, 1, 't', 't')`).run();
    old.close();

    const db = initializeDatabase(file);
    try {
      const columns = db.pragma('table_info(recipes)').map((c) => c.name);
      assert.ok(columns.includes('visibility'));
      assert.ok(columns.includes('deleted_at'));
      assert.deepEqual(db.prepare('SELECT visibility, deleted_at FROM recipes WHERE id = 1').get(), {
        visibility: 'public',
        deleted_at: null,
      });
      assert.throws(() => db.prepare(`UPDATE recipes SET visibility = 'friends'`).run(), /CHECK/);
    } finally {
      db.close();
    }

    // Opening it again is a no-op.
    const reopened = initializeDatabase(file);
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('visibility: the SQLite store saves and updates it', async () => {
  const db = initializeDatabase(':memory:');
  try {
    const store = createSQLiteStore(db);
    const user = await store.createUser({ username: 'alice', email: 'a@x.com', passwordHash: 'h' });
    const base = { authorId: user.id, title: 'T', description: '', prepMinutes: 1, cookMinutes: 1, ingredients: [{ quantity: 1, unit: null, name: 'egg' }], steps: ['Cook.'] };
    assert.equal((await store.createRecipe(base)).visibility, 'public');
    const hidden = await store.createRecipe({ ...base, visibility: 'private' });
    assert.equal(hidden.visibility, 'private');
    assert.equal((await store.updateRecipe(hidden.id, { title: 'Renamed' })).visibility, 'private');
    assert.equal((await store.updateRecipe(hidden.id, { visibility: 'public' })).visibility, 'public');
  } finally {
    db.close();
  }
});
