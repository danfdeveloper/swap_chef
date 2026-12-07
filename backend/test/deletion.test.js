import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { initializeDatabase } from '../src/store/database.js';
import { createSQLiteStore } from '../src/store/sqliteStore.js';
import { bothStores, loggedInAgent, sampleRecipe } from './helpers.js';

const deletedNode = (id, extra = {}) => ({ id, title: null, author: null, deleted: true, ...extra });

// alice publishes #1, bob forks it (#2), carol forks bob's fork (#3).
async function chain(app) {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  const { agent: bob } = await loggedInAgent(app, 'bob');
  const { agent: carol } = await loggedInAgent(app, 'carol');
  await alice.post('/api/recipes').send(sampleRecipe());
  await bob.post('/api/recipes/1/forks').send({});
  await bob.put('/api/recipes/2').send({ title: 'Bob Cookies' });
  await carol.post('/api/recipes/2/forks').send({});
  return { alice, bob, carol };
}

bothStores('delete: only the author can delete, and only while logged in', async (app) => {
  const { alice, bob } = await chain(app);
  assert.equal((await request(app).delete('/api/recipes/1')).status, 401);
  const notYours = await bob.delete('/api/recipes/1');
  assert.equal(notYours.status, 403);
  assert.equal(notYours.body.error.message, 'You can only delete your own recipes');
  assert.equal((await alice.delete('/api/recipes/99')).status, 404);

  const res = await alice.delete('/api/recipes/1');
  assert.equal(res.status, 204);
  assert.equal(res.text, '');
});

bothStores('delete: the recipe leaves browse and all of its pages return 410', async (app) => {
  const { alice } = await chain(app);
  await alice.delete('/api/recipes/1');

  const browse = await request(app).get('/api/recipes');
  assert.deepEqual(browse.body.recipes.map((r) => r.id), [3, 2]);

  for (const url of ['/api/recipes/1', '/api/recipes/1?version=1', '/api/recipes/1/diff', '/api/recipes/1/lineage']) {
    const res = await alice.get(url);
    assert.equal(res.status, 410, url);
    assert.equal(res.body.error.message, 'This recipe was deleted');
  }
  assert.equal((await alice.post('/api/recipes/1/forks').send({})).status, 410);
  assert.equal((await alice.put('/api/recipes/1').send({ title: 'Back' })).status, 410);
  assert.equal((await alice.delete('/api/recipes/1')).status, 410);
});

bothStores('delete: a fork of a deleted recipe shows it as deleted and has no diff', async (app) => {
  const { alice, bob } = await chain(app);
  await alice.delete('/api/recipes/1');

  const fork = await request(app).get('/api/recipes/2');
  assert.equal(fork.status, 200);
  assert.deepEqual(fork.body.recipe.parent, { recipeId: 1, version: 1, title: null, deleted: true });

  const diff = await bob.get('/api/recipes/2/diff');
  assert.equal(diff.status, 410);
  assert.equal(diff.body.error.message, 'The parent recipe was deleted, so there is nothing to compare with');

  // The grandchild's tree still reaches past the deleted original.
  const lineage = await request(app).get('/api/recipes/3/lineage');
  assert.deepEqual(lineage.body.lineage.ancestors, [
    deletedNode(1, { version: 1 }),
    { id: 2, title: 'Bob Cookies', author: { id: 2, username: 'bob' }, version: 1 },
  ]);
  // The grandchild's own parent still exists, so its diff still works.
  assert.equal((await request(app).get('/api/recipes/3/diff')).status, 200);
});

bothStores('delete: a deleted fork shows as deleted in its parent\'s tree and stops counting', async (app) => {
  const { alice, bob } = await chain(app);
  await bob.delete('/api/recipes/2');

  const lineage = await request(app).get('/api/recipes/1/lineage');
  assert.deepEqual(lineage.body.lineage.forks, [deletedNode(2)]);
  assert.equal((await request(app).get('/api/recipes/1')).body.recipe.forkCount, 0);
  const browse = await alice.get('/api/recipes');
  assert.deepEqual(browse.body.recipes.map((r) => [r.id, r.forkCount]), [[3, 0], [1, 0]]);
});

bothStores('delete: a deleted private fork stays hidden from other users', async (app) => {
  const { bob } = await chain(app);
  await bob.put('/api/recipes/2').send({ visibility: 'private' });
  await bob.delete('/api/recipes/2');

  assert.deepEqual((await request(app).get('/api/recipes/1/lineage')).body.lineage.forks, []);
  assert.deepEqual((await bob.get('/api/recipes/1/lineage')).body.lineage.forks, [deletedNode(2)]);
});

test('delete: the SQLite store keeps the row and marks it deleted', async () => {
  const db = initializeDatabase(':memory:');
  try {
    const store = createSQLiteStore(db);
    const user = await store.createUser({ username: 'alice', email: 'a@x.com', passwordHash: 'h' });
    const recipe = await store.createRecipe({
      authorId: user.id, title: 'T', description: '', prepMinutes: 1, cookMinutes: 1,
      ingredients: [{ quantity: 1, unit: null, name: 'egg' }], steps: ['Cook.'],
    });
    assert.equal(recipe.deletedAt, null);
    const deleted = await store.deleteRecipe(recipe.id);
    assert.match(deleted.deletedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal((await store.getRecipe(recipe.id)).title, 'T');
    assert.ok(await store.getVersion(recipe.id, 1));
    // Deleting again keeps the first timestamp.
    assert.equal((await store.deleteRecipe(recipe.id)).deletedAt, deleted.deletedAt);
  } finally {
    db.close();
  }
});
