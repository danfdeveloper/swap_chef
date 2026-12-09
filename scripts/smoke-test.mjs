#!/usr/bin/env node
/**
 * End-to-end smoke test for a running Swap Chef server. It checks every core feature over
 * HTTP the way the browser uses it, against the production build: the React app served by
 * Express, a real SQLite file, and real login sessions. CI runs it after `npm run build`
 * (see .github/workflows/ci.yml). To run it yourself:
 *
 *   npm run build
 *   NODE_ENV=production SESSION_SECRET=local-smoke npm start   # terminal 1
 *   npm run smoke                                              # terminal 2
 *
 * BASE_URL defaults to http://localhost:3000. Every run registers new users, so it also
 * works against a database that already has data. It never calls the Gemini API.
 */
import assert from 'node:assert/strict';

const BASE = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const RUN = Date.now().toString(36); // keeps usernames unique between runs
const PASSWORD = 'smoke-test-password';

// Smallest valid PNG (1x1 pixel).
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010806000000' +
    '1f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082',
  'hex',
);

const sampleRecipe = (title) => ({
  title,
  description: 'Smoke test recipe.',
  prepMinutes: 15,
  cookMinutes: 10,
  ingredients: [
    { quantity: 1, unit: 'cup', name: 'butter, softened' },
    { quantity: 2, unit: null, name: 'eggs' },
  ],
  steps: ['Cream the butter.', 'Beat in the eggs.', 'Bake 10 minutes.'],
});

/** A browser stand-in that keeps its own session cookie. */
class Client {
  constructor(username) {
    this.username = username;
    this.cookie = '';
  }

  async request(method, path, body, headers = {}) {
    // Render terminates HTTPS in front of the app; this header makes the production server
    // treat the request as HTTPS, so it sets its Secure session cookie as it does there.
    const init = { method, redirect: 'manual', headers: { 'x-forwarded-proto': 'https', ...headers } };
    if (this.cookie) init.headers.cookie = this.cookie;
    if (Buffer.isBuffer(body)) {
      init.body = body;
    } else if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    const res = await fetch(BASE + path, init);
    const session = res.headers.getSetCookie().find((c) => c.startsWith('swapchef.sid='));
    if (session) this.cookie = session.split(';')[0];

    const type = res.headers.get('content-type') ?? '';
    let data;
    if (type.includes('application/json')) data = await res.json();
    else if (type.startsWith('image/')) data = Buffer.from(await res.arrayBuffer());
    else data = await res.text();
    return { status: res.status, type, data };
  }

  get(path) {
    return this.request('GET', path);
  }
  post(path, body) {
    return this.request('POST', path, body);
  }
  put(path, body, headers) {
    return this.request('PUT', path, body, headers);
  }
  delete(path) {
    return this.request('DELETE', path);
  }
}

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}\n`);
    console.error(err);
    console.error(`\nSmoke test failed after ${passed} passing checks (${BASE}).`);
    process.exit(1);
  }
}

const guest = new Client(null);
const alice = new Client(`alice_${RUN}`);
const bob = new Client(`bob_${RUN}`);
let original;
let fork;

console.log(`Smoke testing ${BASE}`);

await check('server is healthy', async () => {
  const res = await guest.get('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.data, { status: 'ok' });
});

await check('serves the React app and its assets, including deep links', async () => {
  for (const path of ['/', '/recipes/1/lineage', '/recipes/new']) {
    const res = await guest.get(path);
    assert.equal(res.status, 200, path);
    assert.match(res.type, /text\/html/, path);
    assert.match(res.data, /<div id="root"><\/div>/, path);
  }
  const html = (await guest.get('/')).data;
  const script = html.match(/<script[^>]+src="([^"]+\.js)"/)?.[1];
  assert.ok(script, 'index.html loads a script');
  const js = await guest.get(script);
  assert.equal(js.status, 200, script);
  assert.match(js.type, /javascript/, script);

  const missing = await guest.get('/api/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal(missing.data.error.message, 'Not found');
});

await check('register, log out, and log back in (FR-01)', async () => {
  for (const user of [alice, bob]) {
    const res = await user.post('/api/auth/register', {
      username: user.username,
      email: `${user.username}@example.com`,
      password: PASSWORD,
    });
    assert.equal(res.status, 201, `register ${user.username}`);
    assert.ok(user.cookie, 'the server set a session cookie');
  }
  assert.equal((await alice.get('/api/auth/me')).data.user.username, alice.username);
  assert.equal((await alice.post('/api/auth/logout')).status, 204);
  assert.equal((await alice.get('/api/auth/me')).status, 401);
  assert.equal((await alice.post('/api/auth/login', { username: alice.username, password: 'wrong-password' })).status, 401);
  assert.equal((await alice.post('/api/auth/login', { username: alice.username, password: PASSWORD })).status, 200);
  assert.equal((await alice.get('/api/auth/me')).data.user.username, alice.username);
});

await check('guests cannot publish, and invalid recipes are rejected (FR-01, FR-02)', async () => {
  assert.equal((await guest.post('/api/recipes', sampleRecipe('Nope'))).status, 401);
  const invalid = await alice.post('/api/recipes', { ...sampleRecipe('Bad'), ingredients: [{ quantity: -1, unit: 'cup', name: 'flour' }] });
  assert.equal(invalid.status, 400);
  assert.ok(invalid.data.error.details.some((d) => d.field.startsWith('ingredients')));
});

await check('publishing saves version 1, shown in browse and detail (FR-02, FR-03)', async () => {
  const res = await alice.post('/api/recipes', sampleRecipe(`Smoke Cookies ${RUN}`));
  assert.equal(res.status, 201);
  original = res.data.recipe;
  assert.equal(original.version, 1);
  assert.equal(original.author.username, alice.username);

  const browse = await guest.get('/api/recipes');
  assert.equal(browse.status, 200);
  assert.equal(browse.data.recipes[0].id, original.id, 'newest first');
  const detail = await guest.get(`/api/recipes/${original.id}`);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.data.recipe.steps, original.steps);
});

await check('step edits save a new version, title edits do not, old versions stay (FR-04)', async () => {
  const steps = ['Brown the butter.', 'Beat in the eggs.', 'Bake 11 minutes.'];
  const edited = await alice.put(`/api/recipes/${original.id}`, { steps });
  assert.equal(edited.data.recipe.version, 2);
  const renamed = await alice.put(`/api/recipes/${original.id}`, { title: `Smoke Cookies ${RUN} (renamed)` });
  assert.equal(renamed.data.recipe.version, 2);
  const v1 = await guest.get(`/api/recipes/${original.id}?version=1`);
  assert.deepEqual(v1.data.recipe.steps, original.steps);
  assert.equal((await bob.put(`/api/recipes/${original.id}`, { title: 'Not yours' })).status, 403);
});

await check('fork copies the exact version and leaves the parent unchanged (FR-04)', async () => {
  const before = (await guest.get(`/api/recipes/${original.id}`)).data.recipe;
  const res = await bob.post(`/api/recipes/${original.id}/forks`, { version: 1 });
  assert.equal(res.status, 201);
  fork = res.data.recipe;
  assert.equal(fork.author.username, bob.username);
  assert.deepEqual(fork.parent, { recipeId: original.id, version: 1, title: before.title });
  assert.deepEqual(fork.steps, original.steps);

  const after = (await guest.get(`/api/recipes/${original.id}`)).data.recipe;
  assert.deepEqual({ ...after, forkCount: before.forkCount }, before);
  assert.equal(after.forkCount, before.forkCount + 1);
});

await check('compare reports what the fork changed (FR-05)', async () => {
  await bob.put(`/api/recipes/${fork.id}`, {
    ingredients: [
      { quantity: 1, unit: 'cup', name: 'butter, browned' },
      { quantity: 2, unit: null, name: 'eggs' },
      { quantity: 0.5, unit: 'cup', name: 'pecans' },
    ],
    steps: ['Cream the butter.', 'Beat in the eggs.', 'Fold in the pecans.', 'Bake 10 minutes.'],
  });
  const res = await guest.get(`/api/recipes/${fork.id}/diff`);
  assert.equal(res.status, 200);
  const { diff } = res.data;
  assert.deepEqual(diff.from, { recipeId: original.id, version: 1, title: `Smoke Cookies ${RUN} (renamed)` });
  assert.deepEqual(diff.ingredients.added, [{ quantity: 0.5, unit: 'cup', name: 'pecans' }]);
  assert.equal(diff.ingredients.changed[0].to.name, 'butter, browned');
  assert.deepEqual(diff.steps.added, [{ position: 3, text: 'Fold in the pecans.' }]);
  assert.equal((await guest.get(`/api/recipes/${original.id}/diff`)).status, 400, 'an original has nothing to compare');
});

await check('family tree links the original and its fork (FR-06)', async () => {
  const res = await guest.get(`/api/recipes/${fork.id}/lineage`);
  assert.equal(res.status, 200);
  const { lineage } = res.data;
  assert.deepEqual(lineage.ancestors.map((a) => [a.id, a.version]), [[original.id, 1]]);
  assert.equal(lineage.current.id, fork.id);
  assert.equal(lineage.tree.id, original.id);
  assert.deepEqual(lineage.tree.children.map((c) => [c.id, c.forkedFromVersion]), [[fork.id, 1]]);
  const parentSide = (await guest.get(`/api/recipes/${original.id}/lineage`)).data.lineage;
  assert.deepEqual(parentSide.forks.map((f) => f.id), [fork.id]);
});

await check('likes count once per user and show in browse', async () => {
  assert.equal((await guest.put(`/api/recipes/${original.id}/like`)).status, 401);
  assert.deepEqual((await bob.put(`/api/recipes/${original.id}/like`)).data, { likeCount: 1, likedByMe: true });
  assert.deepEqual((await bob.put(`/api/recipes/${original.id}/like`)).data, { likeCount: 1, likedByMe: true });
  const listed = (await guest.get('/api/recipes')).data.recipes.find((r) => r.id === original.id);
  assert.deepEqual([listed.likeCount, listed.likedByMe], [1, false]);
  assert.deepEqual((await bob.delete(`/api/recipes/${original.id}/like`)).data, { likeCount: 0, likedByMe: false });
});

await check('photos upload and are served back to everyone', async () => {
  const res = await alice.put(`/api/recipes/${original.id}/image`, PNG, { 'content-type': 'image/png' });
  assert.equal(res.status, 200);
  const { imageUrl } = res.data.recipe;
  assert.match(imageUrl, new RegExp(`^/api/recipes/${original.id}/image\\?v=`));
  const image = await guest.get(imageUrl);
  assert.equal(image.status, 200);
  assert.equal(image.type, 'image/png');
  assert.ok(image.data.equals(PNG));
  assert.equal((await bob.put(`/api/recipes/${original.id}/image`, PNG, { 'content-type': 'image/png' })).status, 403);
});

await check('private recipes are hidden from everyone but the author', async () => {
  await alice.put(`/api/recipes/${original.id}`, { visibility: 'private' });
  assert.equal((await guest.get(`/api/recipes/${original.id}`)).status, 403);
  assert.equal((await bob.get(`/api/recipes/${original.id}`)).status, 403);
  assert.equal((await alice.get(`/api/recipes/${original.id}`)).status, 200);
  const browse = (await guest.get('/api/recipes')).data.recipes;
  assert.ok(!browse.some((r) => r.id === original.id), 'left out of browse');
  await alice.put(`/api/recipes/${original.id}`, { visibility: 'public' });
  assert.equal((await guest.get(`/api/recipes/${original.id}`)).status, 200);
});

await check('recipe import is wired up (checked without calling Gemini)', async () => {
  assert.equal((await guest.post('/api/recipes/import', { url: 'https://example.com/' })).status, 401);
  const invalid = await alice.post('/api/recipes/import', { url: 'not a link' });
  assert.equal(invalid.status, 400);
});

await check('deleting keeps forks and shows the recipe as deleted in the tree', async () => {
  assert.equal((await bob.delete(`/api/recipes/${original.id}`)).status, 403);
  assert.equal((await alice.delete(`/api/recipes/${original.id}`)).status, 204);
  assert.equal((await guest.get(`/api/recipes/${original.id}`)).status, 410);
  const forkDetail = (await guest.get(`/api/recipes/${fork.id}`)).data.recipe;
  assert.equal(forkDetail.parent.deleted, true);
  assert.equal((await guest.get(`/api/recipes/${fork.id}/diff`)).status, 410);
  const { tree } = (await guest.get(`/api/recipes/${fork.id}/lineage`)).data.lineage;
  assert.deepEqual([tree.id, tree.deleted, tree.children[0].id], [original.id, true, fork.id]);
});

console.log(`\nAll ${passed} smoke checks passed.`);
