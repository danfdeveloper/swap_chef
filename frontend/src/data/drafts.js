/**
 * Local recipe drafts (browser storage).
 * The API has no draft endpoint yet, so unfinished create/edit forms are saved here.
 */

function storageKey(userId) {
  return `swapchef.drafts.v1.${userId ?? 'guest'}`
}

function readAll(userId) {
  try {
    const raw = localStorage.getItem(storageKey(userId))
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAll(userId, drafts) {
  localStorage.setItem(storageKey(userId), JSON.stringify(drafts))
}

/** @param {number|string|null|undefined} userId @param {string} draftKey */
export function getDraft(userId, draftKey) {
  return readAll(userId)[draftKey] ?? null
}

/** @param {number|string|null|undefined} userId */
export function listDrafts(userId) {
  return Object.entries(readAll(userId))
    .map(([key, draft]) => {
      const isEdit = key.startsWith('edit:')
      return {
        key,
        title: String(draft?.title ?? '').trim() || 'Untitled draft',
        savedAt: draft?.savedAt ?? null,
        kind: isEdit ? 'edit' : 'create',
        recipeId: isEdit ? key.slice('edit:'.length) : null,
      }
    })
    .sort((a, b) => {
      const aTime = a.savedAt ? new Date(a.savedAt).getTime() : 0
      const bTime = b.savedAt ? new Date(b.savedAt).getTime() : 0
      return bTime - aTime
    })
}

/** @param {number|string|null|undefined} userId @param {string} draftKey @param {object} payload */
export function saveDraft(userId, draftKey, payload) {
  const drafts = readAll(userId)
  drafts[draftKey] = {
    ...payload,
    savedAt: new Date().toISOString(),
  }
  writeAll(userId, drafts)
  return drafts[draftKey]
}

/** @param {number|string|null|undefined} userId @param {string} draftKey */
export function clearDraft(userId, draftKey) {
  const drafts = readAll(userId)
  if (!(draftKey in drafts)) return
  delete drafts[draftKey]
  writeAll(userId, drafts)
}

/** New unique key for a create-recipe draft. */
export function newCreateDraftKey() {
  return `create:${Date.now()}`
}

/** @param {number|string} recipeId */
export function draftKeyForEdit(recipeId) {
  return `edit:${recipeId}`
}
