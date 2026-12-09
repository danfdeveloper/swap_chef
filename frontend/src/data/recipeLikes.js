/**
 * Recipe likes stored in this browser, used for mock recipes only.
 *
 * Recipes from the API include `likeCount` and `likedByMe`, which `resolveLikeCount` /
 * `resolveLiked` prefer, and LikeRecipeButton saves those likes on the server.
 */

const STORAGE_KEY = 'swapchef.recipeLikes.v1'

function readAll() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { byUser: {}, counts: {} }
    const parsed = JSON.parse(raw)
    return {
      byUser: parsed?.byUser && typeof parsed.byUser === 'object' ? parsed.byUser : {},
      counts: parsed?.counts && typeof parsed.counts === 'object' ? parsed.counts : {},
    }
  } catch {
    return { byUser: {}, counts: {} }
  }
}

function writeAll(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
}

function userKey(userId) {
  return userId == null || userId === '' ? 'guest' : String(userId)
}

function recipeKey(recipeId) {
  return String(recipeId)
}

/** @param {number|string|null|undefined} userId @param {number|string} recipeId */
export function isLiked(userId, recipeId) {
  if (recipeId == null || recipeId === '') return false
  const liked = readAll().byUser[userKey(userId)]
  return Array.isArray(liked) && liked.includes(recipeKey(recipeId))
}

/** @param {number|string} recipeId */
export function getStoredLikeCount(recipeId) {
  if (recipeId == null || recipeId === '') return 0
  const n = Number(readAll().counts[recipeKey(recipeId)])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

/**
 * Prefer the API's count when present; otherwise the locally stored count.
 * @param {{ id?: number|string, likeCount?: number } | null | undefined} recipe
 */
export function resolveLikeCount(recipe) {
  if (typeof recipe?.likeCount === 'number' && recipe.likeCount >= 0) {
    return Math.floor(recipe.likeCount)
  }
  return getStoredLikeCount(recipe?.id)
}

/**
 * Prefer the API's liked flag (`likedByMe`) when present.
 * @param {{ id?: number|string, likedByMe?: boolean, liked?: boolean } | null | undefined} recipe
 * @param {number|string|null|undefined} userId
 */
export function resolveLiked(recipe, userId) {
  if (typeof recipe?.likedByMe === 'boolean') return recipe.likedByMe
  if (typeof recipe?.liked === 'boolean') return recipe.liked
  return isLiked(userId, recipe?.id)
}

/**
 * Toggle like for this user. Updates the local count.
 * @returns {{ liked: boolean, count: number }}
 */
export function toggleStoredLike(userId, recipeId) {
  if (recipeId == null || recipeId === '') return { liked: false, count: 0 }
  const data = readAll()
  const uKey = userKey(userId)
  const rKey = recipeKey(recipeId)
  const list = Array.isArray(data.byUser[uKey]) ? [...data.byUser[uKey]] : []
  const index = list.indexOf(rKey)
  let liked
  if (index >= 0) {
    list.splice(index, 1)
    liked = false
  } else {
    list.push(rKey)
    liked = true
  }
  data.byUser[uKey] = list

  const current = Number(data.counts[rKey]) || 0
  data.counts[rKey] = Math.max(0, current + (liked ? 1 : -1))
  writeAll(data)
  return { liked, count: data.counts[rKey] }
}

export function clearStoredLikes(recipeId) {
  if (recipeId == null || recipeId === '') return
  const data = readAll()
  const rKey = recipeKey(recipeId)
  delete data.counts[rKey]
  for (const key of Object.keys(data.byUser)) {
    const list = data.byUser[key]
    if (!Array.isArray(list)) continue
    data.byUser[key] = list.filter((id) => id !== rKey)
  }
  writeAll(data)
}
