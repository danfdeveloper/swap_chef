import assert from 'node:assert/strict';
import request from 'supertest';
import { bothStores, loggedInAgent, sampleRecipe } from './helpers.js';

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

// The whole family, the same whichever member you open. forkedFromVersion is the parent
// version each fork was copied from.
const familyTree = {
  ...node(1, 'Classic Cookies', 1, 'alice'),
  forkedFromVersion: null,
  children: [
    {
      ...node(2, 'Bob Cookies', 2, 'bob'),
      forkedFromVersion: 1,
      children: [{ ...node(3, 'Bob Cookies', 3, 'carol'), forkedFromVersion: 1, children: [] }],
    },
    { ...node(4, 'Classic Cookies', 4, 'dave'), forkedFromVersion: 2, children: [] },
  ],
};

bothStores('lineage: original recipe has no ancestors and lists direct forks only', async (app) => {
  await family(app);
  const res = await request(app).get('/api/recipes/1/lineage');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.lineage, {
    ancestors: [],
    current: node(1, 'Classic Cookies', 1, 'alice'),
    forks: [node(2, 'Bob Cookies', 2, 'bob'), node(4, 'Classic Cookies', 4, 'dave')],
    tree: familyTree,
    truncated: false,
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
    tree: familyTree,
    truncated: false,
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

bothStores('tree: private forks are left out, but a hidden recipe above the current one stays as a placeholder', async (app) => {
  const { bob, dave } = await family(app);
  await dave.put('/api/recipes/4').send({ visibility: 'private' });
  await bob.put('/api/recipes/2').send({ visibility: 'private' });

  // Carol's fork (#3) is public, so the tree keeps its private parent #2 as a placeholder to
  // stay connected. Dave's private fork (#4) is simply left out.
  const { tree } = (await request(app).get('/api/recipes/3/lineage')).body.lineage;
  assert.deepEqual(tree.children.map((child) => [child.id, child.title, child.private]), [[2, null, true]]);
  assert.deepEqual(tree.children[0].children.map((child) => child.id), [3]);

  // Seen from the original, #2 is not on the path, so its whole branch is hidden.
  const fromRoot = (await request(app).get('/api/recipes/1/lineage')).body.lineage.tree;
  assert.deepEqual(fromRoot.children, []);

  // Bob sees his own private fork and Carol's under it.
  const bobs = (await bob.get('/api/recipes/1/lineage')).body.lineage.tree;
  assert.deepEqual(bobs.children.map((child) => [child.id, child.title]), [[2, 'Bob Cookies']]);
  assert.deepEqual(bobs.children[0].children.map((child) => child.id), [3]);
});

bothStores('tree: a deleted recipe keeps its place so its forks stay connected', async (app) => {
  const { alice } = await family(app);
  await alice.delete('/api/recipes/1');
  const { tree } = (await request(app).get('/api/recipes/4/lineage')).body.lineage;
  assert.deepEqual([tree.id, tree.title, tree.deleted], [1, null, true]);
  assert.deepEqual(tree.children.map((child) => child.id), [2, 4]);
});
