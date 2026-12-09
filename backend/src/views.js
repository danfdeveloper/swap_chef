// Builds API response shapes (docs/API.md) from store records.

export const userSummary = (user) => ({ id: user.id, username: user.username });

async function authorSummary(store, authorId) {
  const author = await store.getUserById(authorId);
  return author ? userSummary(author) : { id: authorId, username: null };
}

/** Private recipes are visible only to their author. viewerId is the logged-in user's id, if any. */
export const canView = (recipe, viewerId) => recipe.visibility !== 'private' || recipe.authorId === viewerId;

async function visibleForks(store, recipeId, viewerId) {
  return (await store.listForks(recipeId)).filter((fork) => canView(fork, viewerId));
}

/** forkCount: forks the viewer can see that haven't been deleted. */
async function countForks(store, recipeId, viewerId) {
  return (await visibleForks(store, recipeId, viewerId)).filter((fork) => !fork.deletedAt).length;
}

/**
 * Where the frontend loads the recipe's photo: the link for a linked image, the image route
 * for an upload (with ?v= so a replaced photo isn't served from cache), or null.
 */
async function imageUrl(store, recipeId) {
  const image = await store.getRecipeImageInfo(recipeId);
  if (!image) return null;
  return image.url ?? `/api/recipes/${recipeId}/image?v=${encodeURIComponent(image.updatedAt)}`;
}

/**
 * Family-tree node: { id, title, author }. A recipe the viewer can't see, or one that was
 * deleted, keeps its place with title and author hidden and `private` / `deleted` set.
 */
async function treeNode(store, recipe, viewerId) {
  const hidden = !canView(recipe, viewerId);
  if (!hidden && !recipe.deletedAt) {
    return { id: recipe.id, title: recipe.title, author: await authorSummary(store, recipe.authorId) };
  }
  return {
    id: recipe.id,
    title: null,
    author: null,
    ...(hidden && { private: true }),
    ...(recipe.deletedAt && { deleted: true }),
  };
}

// The whole-family tree stops after this many recipes so one huge family can't make the
// response enormous; `truncated` tells the client some branches were left out.
export const MAX_TREE_NODES = 300;

/**
 * Lineage (FR-06): ancestors from the original down to the direct parent, each with the
 * version its child was forked from, plus the current recipe and its direct forks.
 * Stops at a missing parent and guards against cycles so bad data can't loop forever.
 * Private or deleted ancestors keep their place in the chain with title and author hidden.
 * Deleted forks are shown as deleted; private forks the viewer can't see are left out.
 *
 * `tree` is the whole family as nested nodes, starting at the original recipe:
 * { ...node, forkedFromVersion, children: [...] }, where forkedFromVersion is the parent's
 * version the recipe was copied from (null at the root). The same visibility rules apply,
 * except that hidden recipes on the path down to the current recipe are kept as
 * placeholders so the current recipe is always connected to the tree.
 */
export async function recipeLineage(store, recipe, viewerId) {
  const ancestors = [];
  const path = [recipe];
  const seen = new Set([recipe.id]);
  let link = recipe.parent;
  while (link && !seen.has(link.recipeId)) {
    const parent = await store.getRecipe(link.recipeId);
    if (!parent) break;
    seen.add(parent.id);
    path.unshift(parent);
    ancestors.unshift({ ...(await treeNode(store, parent, viewerId)), version: link.version });
    link = parent.parent;
  }

  const forks = await visibleForks(store, recipe.id, viewerId);
  const { tree, truncated } = await familyTree(store, path, viewerId);
  return {
    ancestors,
    current: await treeNode(store, recipe, viewerId),
    forks: await Promise.all(forks.map((fork) => treeNode(store, fork, viewerId))),
    tree,
    truncated,
  };
}

/** Builds `tree` for recipeLineage. `path` runs from the original down to the current recipe. */
async function familyTree(store, path, viewerId) {
  const root = path[0];
  const onPath = new Set(path.map((r) => r.id));
  const seen = new Set();
  let truncated = false;

  async function build(recipe) {
    seen.add(recipe.id);
    const node = {
      ...(await treeNode(store, recipe, viewerId)),
      forkedFromVersion: recipe === root ? null : recipe.parent.version,
      children: [],
    };
    for (const fork of await store.listForks(recipe.id)) {
      if (seen.has(fork.id) || !(canView(fork, viewerId) || onPath.has(fork.id))) continue;
      // Past the limit, keep only the branch leading to the current recipe.
      if (seen.size >= MAX_TREE_NODES && !onPath.has(fork.id)) {
        truncated = true;
        continue;
      }
      node.children.push(await build(fork));
    }
    return node;
  }

  return { tree: await build(root), truncated };
}

/**
 * Browse-list item: { id, title, author, prepMinutes, cookMinutes, imageUrl, visibility,
 * forkCount, likeCount, likedByMe, createdAt }. Times and photo are included so browse
 * needs no extra requests.
 */
export async function recipeListItem(store, recipe, viewerId) {
  const likes = await store.getLikes(recipe.id, viewerId);
  return {
    id: recipe.id,
    title: recipe.title,
    author: await authorSummary(store, recipe.authorId),
    prepMinutes: recipe.prepMinutes,
    cookMinutes: recipe.cookMinutes,
    imageUrl: await imageUrl(store, recipe.id),
    visibility: recipe.visibility,
    forkCount: await countForks(store, recipe.id, viewerId),
    likeCount: likes.count,
    likedByMe: likes.likedByMe,
    createdAt: recipe.createdAt,
  };
}

/**
 * Full recipe at a given version (latest if omitted). Returns null if that version
 * doesn't exist. A parent that is deleted, or private to someone else, is returned with its
 * title hidden and `deleted` / `private` set.
 */
export async function recipeDetail(store, recipe, { viewerId, version: versionNumber } = {}) {
  const version = await store.getVersion(recipe.id, versionNumber);
  if (!version) return null;

  let parent = null;
  if (recipe.parent) {
    const parentRecipe = await store.getRecipe(recipe.parent.recipeId);
    const hidden = parentRecipe && !canView(parentRecipe, viewerId);
    const deleted = Boolean(parentRecipe?.deletedAt);
    parent = {
      ...recipe.parent,
      title: hidden || deleted ? null : (parentRecipe?.title ?? null),
      ...(hidden && { private: true }),
      ...(deleted && { deleted: true }),
    };
  }

  const likes = await store.getLikes(recipe.id, viewerId);
  return {
    id: recipe.id,
    title: recipe.title,
    description: recipe.description,
    prepMinutes: recipe.prepMinutes,
    cookMinutes: recipe.cookMinutes,
    author: await authorSummary(store, recipe.authorId),
    imageUrl: await imageUrl(store, recipe.id),
    visibility: recipe.visibility,
    parent,
    forkCount: await countForks(store, recipe.id, viewerId),
    likeCount: likes.count,
    likedByMe: likes.likedByMe,
    version: version.version,
    versions: await store.listVersions(recipe.id),
    ingredients: version.ingredients,
    steps: version.steps,
    createdAt: recipe.createdAt,
    updatedAt: recipe.updatedAt,
  };
}
