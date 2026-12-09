import express, { Router } from 'express';
import { isDeepStrictEqual } from 'node:util';
import { requireAuth } from '../middleware/requireAuth.js';
import { validateBody } from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { forkSchema, imageUrlSchema, recipeImportSchema, recipeSchema, recipeUpdateSchema } from '../schemas.js';
import { canView, recipeDetail, recipeLineage, recipeListItem } from '../views.js';
import { diffRecipes } from '../diff.js';

const isPositiveInt = (value) => /^[1-9]\d*$/.test(value);

// Recipe photos: these types only (no SVG, which can carry scripts), checked against the
// file's first bytes so a mislabeled upload is rejected.
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_SIGNATURES = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/gif': (b) => b.subarray(0, 4).toString('latin1') === 'GIF8',
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};
const readImage = express.raw({ type: Object.keys(IMAGE_SIGNATURES), limit: MAX_IMAGE_BYTES });

// After readImage: an upload arrives as a Buffer, a link as JSON { url }.
const imageBody = (req, res, next) => {
  if (Buffer.isBuffer(req.body)) {
    const type = req.get('content-type').split(';')[0].trim().toLowerCase();
    if (!req.body.length || !IMAGE_SIGNATURES[type](req.body)) {
      throw new HttpError(400, 'That file is not a valid JPG, PNG, WebP, or GIF image');
    }
    req.image = { mimeType: type, data: req.body };
    return next();
  }
  if (!req.is('application/json')) {
    throw new HttpError(415, 'Upload a JPG, PNG, WebP, or GIF image, or send { "url": "https://..." }');
  }
  validateBody(imageUrlSchema)(req, res, (err) => {
    if (err) return next(err);
    req.image = { url: req.body.url };
    next();
  });
};

// Each import calls a paid AI API, so one account can run only so many in a window.
export const IMPORTS_PER_WINDOW = 10;
const IMPORT_WINDOW_MS = 10 * 60 * 1000;

/**
 * importRecipe turns { url } or { text } into an editor draft (see recipeImport.js). It is
 * null when the server has no Gemini API key, and import then answers 503.
 */
export function createRecipesRouter(store, { importRecipe = null } = {}) {
  const router = Router();
  const recentImports = new Map(); // userId -> times of recent imports

  const checkImportLimit = (userId) => {
    const now = Date.now();
    const times = (recentImports.get(userId) ?? []).filter((time) => now - time < IMPORT_WINDOW_MS);
    if (times.length >= IMPORTS_PER_WINDOW) {
      throw new HttpError(429, 'You have imported a lot of recipes in a short time. Try again in a few minutes.');
    }
    recentImports.set(userId, [...times, now]);
  };

  // For /:id routes: reject non-numeric IDs and load the recipe into req.recipe, or 404.
  // A private recipe is 403 for everyone but its author, and a deleted recipe is 410, which
  // covers detail, diff, lineage, forking, editing, and deleting. Placed after requireAuth so
  // logged-out users get 401 before any lookup.
  const loadRecipe = async (req, res, next) => {
    const { id } = req.params;
    const recipe = isPositiveInt(id) ? await store.getRecipe(Number(id)) : null;
    if (!recipe) throw new HttpError(404, 'Recipe not found');
    if (!canView(recipe, req.session.userId)) throw new HttpError(403, 'This recipe is private');
    if (recipe.deletedAt) throw new HttpError(410, 'This recipe was deleted');
    req.recipe = recipe;
    next();
  };

  const requireAuthor = (message) => (req, res, next) => {
    if (req.recipe.authorId !== req.session.userId) throw new HttpError(403, message);
    next();
  };

  // ---- Public ----

  // Browse: newest first. Deleted recipes and other users' private recipes are left out.
  router.get('/', async (req, res) => {
    const viewerId = req.session.userId;
    const recipes = (await store.listRecipes()).filter((r) => !r.deletedAt && canView(r, viewerId));
    res.json({ recipes: await Promise.all(recipes.map((r) => recipeListItem(store, r, viewerId))) });
  });

  // Detail at the latest version, or ?version=N.
  router.get('/:id', loadRecipe, async (req, res) => {
    const { version } = req.query;
    if (version !== undefined && !isPositiveInt(version)) {
      throw new HttpError(400, 'version must be a positive whole number');
    }
    const recipe = await recipeDetail(store, req.recipe, {
      viewerId: req.session.userId,
      version: version && Number(version),
    });
    if (!recipe) throw new HttpError(404, 'Version not found');
    res.json({ recipe });
  });

  // Diff (FR-05): the fork's latest version against the exact parent version it was
  // forked from. Rules are documented in src/diff.js.
  router.get('/:id/diff', loadRecipe, async (req, res) => {
    const fork = req.recipe;
    if (!fork.parent) throw new HttpError(400, 'This recipe is an original, so there is no parent to compare with');
    const parentRecipe = await store.getRecipe(fork.parent.recipeId);
    if (parentRecipe?.deletedAt) {
      throw new HttpError(410, 'The parent recipe was deleted, so there is nothing to compare with');
    }
    const parentVersion = parentRecipe && (await store.getVersion(parentRecipe.id, fork.parent.version));
    if (!parentVersion) throw new HttpError(404, 'Parent version not found');
    const forkVersion = await store.getVersion(fork.id);
    // SQLite captures parent metadata at fork time. The in-memory test store
    // retains the original behavior when no snapshot method is provided.
    const parentSnapshot = await store.getForkParentSnapshot?.(fork.id);
    const comparisonParent = parentSnapshot ? { ...parentRecipe, ...parentSnapshot } : parentRecipe;
    res.json({
      diff: diffRecipes({ recipe: comparisonParent, version: parentVersion }, { recipe: fork, version: forkVersion }),
    });
  });

  // The uploaded photo's bytes. Same access rules as the recipe (private 403, deleted 410).
  // Linked photos are loaded straight from their link, so they 404 here.
  router.get('/:id/image', loadRecipe, async (req, res) => {
    const image = await store.getRecipeImage(req.recipe.id);
    if (!image?.data) throw new HttpError(404, 'This recipe has no uploaded photo');
    res.set({
      'Content-Type': image.mimeType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-cache',
    });
    res.send(image.data);
  });

  // Lineage (FR-06): ancestry chain and direct forks.
  router.get('/:id/lineage', loadRecipe, async (req, res) => {
    res.json({ lineage: await recipeLineage(store, req.recipe, req.session.userId) });
  });

  // ---- Logged-in only ----

  // Publish an original recipe as version 1.
  router.post('/', requireAuth, validateBody(recipeSchema), async (req, res) => {
    const created = await store.createRecipe({ ...req.body, authorId: req.session.userId, parent: null });
    res.status(201).json({ recipe: await recipeDetail(store, created, { viewerId: req.session.userId }) });
  });

  // Import: read a recipe from a link or pasted text and return a draft for the editor.
  // Nothing is saved; the user reviews the draft and publishes it with POST /.
  router.post('/import', requireAuth, validateBody(recipeImportSchema), async (req, res) => {
    if (!importRecipe) {
      throw new HttpError(503, 'Recipe import is not set up on this server (GEMINI_API_KEY is missing).');
    }
    checkImportLimit(req.session.userId);
    res.json(await importRecipe(req.body));
  });

  // Fork: copy a version (the one in the body, or the latest) into a new recipe owned by
  // the current user, recording the exact parent version. The parent is never modified.
  // The fork starts with the parent's visibility, so forking your own private recipe
  // doesn't publish a copy of it.
  router.post('/:id/forks', requireAuth, loadRecipe, validateBody(forkSchema), async (req, res) => {
    const parent = req.recipe;
    const source = await store.getVersion(parent.id, req.body.version);
    if (!source) throw new HttpError(404, 'Version not found');
    const created = await store.createRecipe({
      authorId: req.session.userId,
      title: parent.title,
      description: parent.description,
      prepMinutes: parent.prepMinutes,
      cookMinutes: parent.cookMinutes,
      visibility: parent.visibility,
      ingredients: source.ingredients,
      steps: source.steps,
      parent: { recipeId: parent.id, version: source.version },
    });
    res.status(201).json({ recipe: await recipeDetail(store, created, { viewerId: req.session.userId }) });
  });

  // Edit (author only). Title/description/times/visibility update the recipe directly. A new version
  // is saved only if ingredients or steps actually differ from the latest version (FR-04),
  // so re-saving the full form without changing them doesn't create an empty version.
  router.put('/:id', requireAuth, loadRecipe, validateBody(recipeUpdateSchema), async (req, res) => {
    const recipe = req.recipe;
    if (recipe.authorId !== req.session.userId) {
      throw new HttpError(403, 'You can only edit your own recipes');
    }

    const { ingredients, steps, ...fields } = req.body;
    const latest = await store.getVersion(recipe.id);
    const next = { ingredients: ingredients ?? latest.ingredients, steps: steps ?? latest.steps };
    const contentChanged =
      !isDeepStrictEqual(next.ingredients, latest.ingredients) || !isDeepStrictEqual(next.steps, latest.steps);
    const fieldsChanged = Object.entries(fields).some(([key, value]) => recipe[key] !== value);

    if (contentChanged) await store.addVersion(recipe.id, next);
    const updated = contentChanged || fieldsChanged ? await store.updateRecipe(recipe.id, fields) : recipe;
    res.json({ recipe: await recipeDetail(store, updated, { viewerId: req.session.userId }) });
  });

  // Delete (author only). Soft delete: the recipe leaves browse and its pages return 410,
  // while forks keep their parent link and show it as deleted in the family tree.
  router.delete('/:id', requireAuth, loadRecipe, async (req, res) => {
    if (req.recipe.authorId !== req.session.userId) {
      throw new HttpError(403, 'You can only delete your own recipes');
    }
    await store.deleteRecipe(req.recipe.id);
    await store.deleteRecipeImage(req.recipe.id);
    res.status(204).end();
  });

  // Like or unlike a recipe. Anyone logged in can like any recipe they can see, once.
  // Both return { likeCount, likedByMe } so the button can update from the answer.
  for (const [method, liked] of [['put', true], ['delete', false]]) {
    router[method]('/:id/like', requireAuth, loadRecipe, async (req, res) => {
      const likes = await store.setLike(req.recipe.id, req.session.userId, liked);
      res.json({ likeCount: likes.count, likedByMe: likes.likedByMe });
    });
  }

  // Set the photo (author only): image bytes with an image Content-Type (max 2 MB), or
  // JSON { url } to link to an image elsewhere. Replaces any existing photo.
  router.put(
    '/:id/image',
    requireAuth,
    loadRecipe,
    requireAuthor('You can only change your own recipes'),
    readImage,
    imageBody,
    async (req, res) => {
      await store.setRecipeImage(req.recipe.id, req.image);
      res.json({ recipe: await recipeDetail(store, req.recipe, { viewerId: req.session.userId }) });
    },
  );

  // Remove the photo (author only).
  router.delete('/:id/image', requireAuth, loadRecipe, requireAuthor('You can only change your own recipes'), async (req, res) => {
    await store.deleteRecipeImage(req.recipe.id);
    res.status(204).end();
  });

  return router;
}
