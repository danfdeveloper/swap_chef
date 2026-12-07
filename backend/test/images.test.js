import assert from 'node:assert/strict';
import request from 'supertest';
import { MAX_IMAGE_BYTES } from '../src/routes/recipes.js';
import { bothStores, loggedInAgent, sampleRecipe } from './helpers.js';

// Smallest real files of each type (only the first bytes are checked).
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010806000000' +
    '1f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082',
  'hex',
);
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

async function withRecipe(app, extra = {}) {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  const { agent: bob } = await loggedInAgent(app, 'bob');
  await alice.post('/api/recipes').send({ ...sampleRecipe(), ...extra });
  return { alice, bob };
}

const upload = (agent, body, type = 'image/png') =>
  agent.put('/api/recipes/1/image').set('Content-Type', type).send(body);

bothStores('images: the author uploads a photo that everyone sees', async (app) => {
  const { alice } = await withRecipe(app);
  const res = await upload(alice, PNG);
  assert.equal(res.status, 200);
  const { imageUrl } = res.body.recipe;
  assert.match(imageUrl, /^\/api\/recipes\/1\/image\?v=/);

  // Same URL in detail and browse, for guests too.
  assert.equal((await request(app).get('/api/recipes/1')).body.recipe.imageUrl, imageUrl);
  assert.equal((await request(app).get('/api/recipes')).body.recipes[0].imageUrl, imageUrl);

  const image = await request(app).get(imageUrl).buffer(true).parse((r, done) => {
    const chunks = [];
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => done(null, Buffer.concat(chunks)));
  });
  assert.equal(image.status, 200);
  assert.equal(image.headers['content-type'], 'image/png');
  assert.equal(image.headers['x-content-type-options'], 'nosniff');
  assert.ok(image.body.equals(PNG));
});

bothStores('images: replacing a photo changes its URL so browsers load the new one', async (app) => {
  const { alice } = await withRecipe(app);
  const first = (await upload(alice, PNG)).body.recipe.imageUrl;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = await upload(alice, JPEG, 'image/jpeg');
  assert.notEqual(second.body.recipe.imageUrl, first);
  assert.equal((await request(app).get('/api/recipes/1/image')).headers['content-type'], 'image/jpeg');
});

bothStores('images: a linked photo is returned as its link', async (app) => {
  const { alice } = await withRecipe(app);
  const url = 'https://images.example.com/cookies.jpg';
  const res = await alice.put('/api/recipes/1/image').send({ url });
  assert.equal(res.status, 200);
  assert.equal(res.body.recipe.imageUrl, url);
  assert.equal((await request(app).get('/api/recipes/1/image')).status, 404);

  for (const bad of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'not a url']) {
    const rejected = await alice.put('/api/recipes/1/image').send({ url: bad });
    assert.equal(rejected.status, 400, bad);
    assert.equal(rejected.body.error.details[0].field, 'url');
  }
});

bothStores('images: bad uploads are rejected', async (app) => {
  const { alice } = await withRecipe(app);
  const fake = await upload(alice, Buffer.from('<script>alert(1)</script>'));
  assert.equal(fake.status, 400);
  assert.equal(fake.body.error.message, 'That file is not a valid JPG, PNG, WebP, or GIF image');

  const svg = await upload(alice, '<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml');
  assert.equal(svg.status, 415);

  const big = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]);
  const tooBig = await upload(alice, big);
  assert.equal(tooBig.status, 413);
  assert.match(tooBig.body.error.message, /2 MB/);

  assert.equal((await request(app).get('/api/recipes/1')).body.recipe.imageUrl, null);
});

bothStores('images: only the author can change or remove the photo', async (app) => {
  const { alice, bob } = await withRecipe(app);
  assert.equal((await upload(request(app), PNG)).status, 401);
  assert.equal((await upload(bob, PNG)).status, 403);
  assert.equal((await bob.put('/api/recipes/1/image').send({ url: 'https://x.com/a.png' })).status, 403);

  await upload(alice, PNG);
  assert.equal((await bob.delete('/api/recipes/1/image')).status, 403);
  assert.equal((await alice.delete('/api/recipes/1/image')).status, 204);
  assert.equal((await request(app).get('/api/recipes/1')).body.recipe.imageUrl, null);
  assert.equal((await request(app).get('/api/recipes/1/image')).status, 404);
});

bothStores('images: a private or deleted recipe\'s photo is protected like the recipe', async (app) => {
  const { alice, bob } = await withRecipe(app, { visibility: 'private' });
  await upload(alice, PNG);
  assert.equal((await request(app).get('/api/recipes/1/image')).status, 403);
  assert.equal((await bob.get('/api/recipes/1/image')).status, 403);
  assert.equal((await alice.get('/api/recipes/1/image')).status, 200);

  await alice.delete('/api/recipes/1');
  assert.equal((await alice.get('/api/recipes/1/image')).status, 410);
  assert.equal((await upload(alice, PNG)).status, 410);
});
