/**
 * Recipe visibility ("public" | "private").
 *
 * The API stores and enforces visibility: other users' private recipes are left out
 * of browse and return 403. `recipe.visibility` from the API always wins (see
 * `resolveVisibility`). The browser copy is only used for mock data when the API is
 * unreachable.
 */

export const VISIBILITY = {
  PUBLIC: 'public',
  PRIVATE: 'private',
}

const STORAGE_KEY = 'swapchef.recipeVisibility.v1'

function readAll() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAll(map) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
}

/** @param {number|string} recipeId @returns {'public'|'private'} */
export function getStoredVisibility(recipeId) {
  if (recipeId == null || recipeId === '') return VISIBILITY.PUBLIC
  return readAll()[String(recipeId)] === VISIBILITY.PRIVATE
    ? VISIBILITY.PRIVATE
    : VISIBILITY.PUBLIC
}

/** @param {number|string} recipeId @param {'public'|'private'} visibility */
export function setStoredVisibility(recipeId, visibility) {
  if (recipeId == null || recipeId === '') return
  const map = readAll()
  const key = String(recipeId)
  if (visibility === VISIBILITY.PRIVATE) {
    map[key] = VISIBILITY.PRIVATE
  } else {
    delete map[key]
  }
  writeAll(map)
}

export function clearStoredVisibility(recipeId) {
  setStoredVisibility(recipeId, VISIBILITY.PUBLIC)
}

/** Prefer the API's value when present, otherwise the locally stored one. */
export function resolveVisibility(recipe) {
  if (recipe?.visibility === VISIBILITY.PRIVATE) return VISIBILITY.PRIVATE
  if (recipe?.visibility === VISIBILITY.PUBLIC) return VISIBILITY.PUBLIC
  return getStoredVisibility(recipe?.id)
}

/**
 * Whether `user` may see `recipe` (private recipes are author-only).
 * @param {{ id: number, author?: { id: number } }} recipe
 * @param {{ id: number } | null} user
 */
export function canViewRecipe(recipe, user) {
  if (resolveVisibility(recipe) !== VISIBILITY.PRIVATE) return true
  return Boolean(user && recipe?.author?.id === user.id)
}
