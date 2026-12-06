/**
 * Recipe images stored in this browser (optional backlog feature).
 * Keys by recipe id; drafts use draft keys until publish.
 */

const STORAGE_KEY = 'swapchef.recipeImages.v1'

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

/** @param {number|string} recipeKey */
export function getRecipeImage(recipeKey) {
  if (recipeKey == null || recipeKey === '') return null
  return readAll()[String(recipeKey)] ?? null
}

/** @param {number|string} recipeKey @param {string|null} imageDataUrlOrUrl */
export function setRecipeImage(recipeKey, imageDataUrlOrUrl) {
  if (recipeKey == null || recipeKey === '') return
  const map = readAll()
  const key = String(recipeKey)
  if (!imageDataUrlOrUrl) {
    delete map[key]
  } else {
    map[key] = imageDataUrlOrUrl
  }
  writeAll(map)
}

/** @param {number|string} recipeKey */
export function clearRecipeImage(recipeKey) {
  setRecipeImage(recipeKey, null)
}

/**
 * Read a File as a data URL (for local preview + storage).
 * @param {File} file
 * @returns {Promise<string>}
 */
export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Could not read image file'))
    reader.readAsDataURL(file)
  })
}
