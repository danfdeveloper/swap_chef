import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createMemoryStore } from '../src/store/memoryStore.js';
import { initializeDatabase } from '../src/store/database.js';
import { createSQLiteStore } from '../src/store/sqliteStore.js';
import { loggedInAgent, sampleRecipe } from './helpers.js';

// Run every test against both stores so the routes behave the same on SQLite.
const stores = {
  memory: () => ({ store: createMemoryStore(), close: () => {} }),
  sqlite: () => {
    const db = initializeDatabase(':memory:');
    return { store: createSQLiteStore(db), close: () => db.close() };
  },
};

function bothStores(name, fn) {
  for (const [kind, make] of Object.entries(stores)) {
    test(`${name} [${kind}]`, async () => {
      const { store, close } = make();
      try {
        await fn(createApp({ store }));
      } finally {
        close();
      }
    });
  }
}

// alice publishes #1, bob forks it (#2), carol forks bob's fork (#3), dave forks #1 (#4).
async function family(app) {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  const { agent: bob } = await loggedInAgent(app, 'bob');
  const { agent: carol } = await loggedInAgent(app, 'carol');
  const { agent: dave } = await loggedInAgent(app, 'dave');
  await alice.post('/api/recipes').send(sampleRecipe());
  await alice.put('/api/recipes/1').send({ steps: ['Cream butter and sugar.', 'Beat in eggs.', 'Bake 11 minutes.'] });
  await bob.post('/api/recipes/1/forks').send({ version: 1 });
  await bob.put('/api/recipes/2').send({ title: 'Bob Cookies' });
  await carol.post('/api/recipes/2/forks');
  await dave.post('/api/recipes/1/forks');
  return { alice, bob, carol, dave };
}

const node = (id, title, authorId, username) => ({ id, title, author: { id: authorId, username } });

bothStores('lineage: original recipe has no ancestors and lists direct forks only', async (app) => {
  await family(app);
  const res = await request(app).get('/api/recipes/1/lineage');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.lineage, {
    ancestors: [],
    current: node(1, 'Classic Cookies', 1, 'alice'),
    forks: [node(2, 'Bob Cookies', 2, 'bob'), node(4, 'Classic Cookies', 4, 'dave')],
  });
});

bothStores('lineage: multi-generation ancestry is original-first with forked-from versions', async (app) => {
  await family(app);
  const res = await request(app).get('/api/recipes/3/lineage');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.lineage, {
    ancestors: [
      { ...node(1, 'Classic Cookies', 1, 'alice'), version: 1 },
      { ...node(2, 'Bob Cookies', 2, 'bob'), version: 1 },
    ],
    current: node(3, 'Bob Cookies', 3, 'carol'), // forks copy the parent's title
    forks: [],
  });

  const middle = (await request(app).get('/api/recipes/2/lineage')).body.lineage;
  assert.deepEqual(middle.ancestors, [{ ...node(1, 'Classic Cookies', 1, 'alice'), version: 1 }]);
  assert.deepEqual(middle.forks, [node(3, 'Bob Cookies', 3, 'carol')]);

  // dave forked the latest version (2) of #1
  const dave = (await request(app).get('/api/recipes/4/lineage')).body.lineage;
  assert.equal(dave.ancestors[0].version, 2);
});

bothStores('lineage: 404 for a missing recipe, public for guests', async (app) => {
  assert.equal((await request(app).get('/api/recipes/99/lineage')).status, 404);
  assert.equal((await request(app).get('/api/recipes/abc/lineage')).status, 404);
});

bothStores('diff: original recipes get 400; missing recipes 404', async (app) => {
  await family(app);
  const res = await request(app).get('/api/recipes/1/diff');
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /original/);
  assert.equal((await request(app).get('/api/recipes/99/diff')).status, 404);
});

bothStores('diff: a fresh fork compares equal except for edited fields', async (app) => {
  await family(app);
  const res = await request(app).get('/api/recipes/2/diff');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.diff, {
    from: { recipeId: 1, version: 1, title: 'Classic Cookies' },
    to: { recipeId: 2, version: 1, title: 'Bob Cookies' },
    fields: [{ field: 'title', from: 'Classic Cookies', to: 'Bob Cookies' }],
    ingredients: { added: [], removed: [], changed: [] },
    steps: { added: [], removed: [], changed: [] },
  });
});

bothStores('diff: compares against the exact parent version, not the parent latest', async (app) => {
  const { bob } = await family(app);
  // bob forked v1 of #1 ("Bake 10 minutes."); #1 is now at v2 ("Bake 11 minutes.").
  await bob.put('/api/recipes/2').send({
    ingredients: [
      { quantity: 1, unit: 'cup', name: 'butter, browned' },
      { quantity: 0.75, unit: 'cup', name: 'brown sugar' },
      { quantity: 3, unit: null, name: 'eggs' },
    ],
    steps: ['Brown the butter and cool it.', 'Cream butter and sugar.', 'Beat in eggs.', 'Bake 12 minutes.'],
  });

  const { diff } = (await request(app).get('/api/recipes/2/diff')).body;
  assert.deepEqual(diff.from, { recipeId: 1, version: 1, title: 'Classic Cookies' });
  assert.deepEqual(diff.to, { recipeId: 2, version: 2, title: 'Bob Cookies' });
  assert.deepEqual(diff.ingredients, {
    added: [{ quantity: 0.75, unit: 'cup', name: 'brown sugar' }],
    removed: [{ quantity: 0.75, unit: 'cup', name: 'sugar' }],
    changed: [
      { from: { quantity: 1, unit: 'cup', name: 'butter, softened' }, to: { quantity: 1, unit: 'cup', name: 'butter, browned' } },
      { from: { quantity: 2, unit: null, name: 'eggs' }, to: { quantity: 3, unit: null, name: 'eggs' } },
    ],
  });
  assert.deepEqual(diff.steps, {
    added: [{ position: 1, text: 'Brown the butter and cool it.' }],
    removed: [],
    changed: [{ position: 4, from: 'Bake 10 minutes.', to: 'Bake 12 minutes.' }],
  });
});

bothStores('diff: grandchild compares with its direct parent only', async (app) => {
  await family(app);
  const { diff } = (await request(app).get('/api/recipes/3/diff')).body;
  assert.deepEqual(diff.from, { recipeId: 2, version: 1, title: 'Bob Cookies' });
  assert.deepEqual(diff.fields, []);
  assert.deepEqual(diff.ingredients, { added: [], removed: [], changed: [] });
});
