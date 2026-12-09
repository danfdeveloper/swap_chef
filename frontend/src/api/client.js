const API_BASE = import.meta.env.VITE_API_BASE ?? '/api'

export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {{ field?: string, message: string }[]} [details]
   */
  constructor(status, message, details = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
  }
}

/**
 * @param {string} path - Path under /api, e.g. "/recipes"
 * @param {RequestInit} [options]
 */
export async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers ?? {})
  if (options.body != null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  })

  if (response.status === 204) {
    return null
  }

  let body = null
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    body = await response.json()
  }

  if (!response.ok) {
    const details = body?.error?.details ?? []
    let message = body?.error?.message ?? `Request failed (${response.status})`
    // Backend currently maps 501 through the generic >=500 error text.
    if (response.status === 501) {
      message =
        'This API endpoint is not implemented yet. The UI is ready once the backend route is wired.'
    }
    throw new ApiError(response.status, message, details)
  }

  return body
}

export function register(payload) {
  return apiRequest('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function login(payload) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function logout() {
  return apiRequest('/auth/logout', { method: 'POST' })
}

export function getMe() {
  return apiRequest('/auth/me')
}

export function listRecipes() {
  return apiRequest('/recipes')
}

/** @param {number|string} id @param {number|string} [version] */
export function getRecipe(id, version) {
  const query = version != null && version !== '' ? `?version=${encodeURIComponent(version)}` : ''
  return apiRequest(`/recipes/${id}${query}`)
}

export function publishRecipe(payload) {
  return apiRequest('/recipes', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/**
 * Prefill the create form from a public recipe URL, or from the recipe's text pasted in
 * (for sites that block the server from reading them).
 * POST /api/recipes/import → { draft, source }.
 * @param {string} urlOrText
 */
export function importRecipeFromUrl(urlOrText) {
  const value = urlOrText.trim()
  const body = /^https?:\/\/\S+$/i.test(value) ? { url: value } : { text: value }
  return apiRequest('/recipes/import', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

/**
 * Fork a recipe. Pass the version being viewed to fork that exact version;
 * omit it to fork the latest.
 * @param {number|string} id
 * @param {number} [version]
 */
export function forkRecipe(id, version) {
  return apiRequest(`/recipes/${id}/forks`, {
    method: 'POST',
    ...(version != null && { body: JSON.stringify({ version }) }),
  })
}

/** @param {number|string} id @param {object} payload */
export function updateRecipe(id, payload) {
  return apiRequest(`/recipes/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

/** @param {number|string} id */
export function deleteRecipe(id) {
  return apiRequest(`/recipes/${id}`, { method: 'DELETE' })
}

/**
 * True when the API couldn't be reached (network error, or the dev proxy or host failed
 * with a 5xx). Pages fall back to mock data only then, never for a real answer like 404.
 */
export function isApiUnavailable(error) {
  return error instanceof TypeError || (error instanceof ApiError && error.status >= 500)
}

/**
 * Upload a photo (a data: URL from the file picker). The server accepts JPG, PNG, WebP,
 * or GIF up to 2 MB.
 * @param {number|string} id @param {string} dataUrl
 */
export async function uploadRecipeImage(id, dataUrl) {
  const blob = await (await fetch(dataUrl)).blob()
  return apiRequest(`/recipes/${id}/image`, {
    method: 'PUT',
    headers: { 'Content-Type': blob.type },
    body: blob,
  })
}

/** Use an image hosted elsewhere as the photo. @param {number|string} id @param {string} url */
export function linkRecipeImage(id, url) {
  return apiRequest(`/recipes/${id}/image`, {
    method: 'PUT',
    body: JSON.stringify({ url }),
  })
}

/** @param {number|string} id */
export function deleteRecipeImage(id) {
  return apiRequest(`/recipes/${id}/image`, { method: 'DELETE' })
}

/**
 * `recipe.imageUrl` from the API is either a link elsewhere or an `/api/...` path for an
 * uploaded photo; the path is resolved against API_BASE in case the API is on another host.
 * @param {string | null | undefined} url
 */
export function resolveImageUrl(url) {
  if (!url) return null
  return url.startsWith('/api/') ? `${API_BASE}${url.slice('/api'.length)}` : url
}

/** @param {number|string} id */
export function getRecipeDiff(id) {
  return apiRequest(`/recipes/${id}/diff`)
}

/** @param {number|string} id */
export function getRecipeLineage(id) {
  return apiRequest(`/recipes/${id}/lineage`)
}

/** Like a recipe. Returns { likeCount, likedByMe }. @param {number|string} id */
export function likeRecipe(id) {
  return apiRequest(`/recipes/${id}/like`, { method: 'PUT' })
}

/** Remove your like. Returns { likeCount, likedByMe }. @param {number|string} id */
export function unlikeRecipe(id) {
  return apiRequest(`/recipes/${id}/like`, { method: 'DELETE' })
}
