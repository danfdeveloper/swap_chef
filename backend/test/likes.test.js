import assert from 'node:assert/strict';
import request from 'supertest';
import { bothStores, loggedInAgent, sampleRecipe } from './helpers.js';

async function setup(app) {
  const { agent: alice } = await loggedInAgent(app, 'alice');
  const { agent: bob } = await loggedInAgent(app, 'bob');
  await alice.post('/api/recipes').send(sampleRecipe());
  return { alice, bob };
}

const likesOf = async (agent, id = 1) => {
  const { likeCount, likedByMe } = (await agent.get(`/api/recipes/${id}`)).body.recipe;
  return { likeCount, likedByMe };
};

bothStores('likes: logged-in users like and unlike once each, and everyone sees the count', async (app) => {
  const { alice, bob } = await setup(app);
  assert.deepEqual(await likesOf(request(app)), { likeCount: 0, likedByMe: false });

  const liked = await bob.put('/api/recipes/1/like');
  assert.equal(liked.status, 200);
  assert.deepEqual(liked.body, { likeCount: 1, likedByMe: true });
  // Liking again doesn't count twice.
  assert.deepEqual((await bob.put('/api/recipes/1/like')).body, { likeCount: 1, likedByMe: true });
  // Authors can like their own recipe too.
  assert.deepEqual((await alice.put('/api/recipes/1/like')).body, { likeCount: 2, likedByMe: true });

  assert.deepEqual(await likesOf(request(app)), { likeCount: 2, likedByMe: false });
  assert.deepEqual(await likesOf(bob), { likeCount: 2, likedByMe: true });
  const browse = (await bob.get('/api/recipes')).body.recipes[0];
  assert.deepEqual([browse.likeCount, browse.likedByMe], [2, true]);

  assert.deepEqual((await bob.delete('/api/recipes/1/like')).body, { likeCount: 1, likedByMe: false });
  // Unliking something you haven't liked is harmless.
  assert.deepEqual((await bob.delete('/api/recipes/1/like')).body, { likeCount: 1, likedByMe: false });
  assert.deepEqual(await likesOf(bob), { likeCount: 1, likedByMe: false });
});

bothStores('likes: guests get 401, and private, deleted, or missing recipes cannot be liked', async (app) => {
  const { alice, bob } = await setup(app);
  assert.equal((await request(app).put('/api/recipes/1/like')).status, 401);
  assert.equal((await bob.put('/api/recipes/99/like')).status, 404);

  await alice.put('/api/recipes/1').send({ visibility: 'private' });
  assert.equal((await bob.put('/api/recipes/1/like')).status, 403);
  assert.equal((await alice.put('/api/recipes/1/like')).status, 200);

  await alice.delete('/api/recipes/1');
  assert.equal((await alice.put('/api/recipes/1/like')).status, 410);
});

bothStores('likes: a fork starts with no likes of its own', async (app) => {
  const { bob } = await setup(app);
  await bob.put('/api/recipes/1/like');
  const fork = await bob.post('/api/recipes/1/forks');
  assert.deepEqual([fork.body.recipe.likeCount, fork.body.recipe.likedByMe], [0, false]);
});
