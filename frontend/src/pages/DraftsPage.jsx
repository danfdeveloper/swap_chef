import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { FoodCluster } from '../components/FoodArt'
import LoadingBlock from '../components/LoadingBlock'
import { clearDraft, listDrafts } from '../data/drafts'

function DraftsPage() {
  const { user, isAuthenticated, loading } = useAuth()
  const [version, setVersion] = useState(0)

  const drafts = useMemo(() => {
    if (!user) return []
    return listDrafts(user.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version forces refresh after delete
  }, [user, version])

  if (loading) {
    return (
      <section className="page">
        <LoadingBlock label="Checking session…" />
      </section>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: '/drafts' }} />
  }

  function draftPath(draft) {
    const query = `?draft=${encodeURIComponent(draft.key)}`
    if (draft.kind === 'edit' && draft.recipeId) {
      return `/recipes/${draft.recipeId}/edit${query}`
    }
    return `/recipes/new${query}`
  }

  function removeDraft(event, draft) {
    event.preventDefault()
    event.stopPropagation()
    clearDraft(user.id, draft.key)
    setVersion((value) => value + 1)
  }

  return (
    <section className="page">
      <header className="page-header page-header--split">
        <div>
          <h1>My drafts</h1>
          <p className="page-lede">
            Unfinished recipes saved in this browser. Click a draft to keep editing or
            publish it.
          </p>
          <FoodCluster kinds={['lemon', 'spoon', 'leaf']} size={40} className="page-header__art" />
        </div>
        <Link className="button" to="/recipes/new">
          New recipe
        </Link>
      </header>

      {drafts.length === 0 ? (
        <div className="empty-state">
          <h2>No drafts yet</h2>
          <p className="muted">
            Use <strong>Save as draft</strong> while creating or editing a recipe.
          </p>
          <Link className="button" to="/recipes/new">
            Start a recipe
          </Link>
        </div>
      ) : (
        <ul className="recipe-list">
          {drafts.map((draft) => (
            <li key={draft.key} className="recipe-list__item draft-list__item">
              <Link to={draftPath(draft)} className="recipe-list__link draft-list__link">
                <span className="recipe-list__title">{draft.title}</span>
                <span className="recipe-list__meta">
                  {draft.kind === 'edit'
                    ? `Edit draft · recipe #${draft.recipeId}`
                    : 'New recipe draft'}
                  {draft.savedAt
                    ? ` · saved ${new Date(draft.savedAt).toLocaleString()}`
                    : ''}
                </span>
              </Link>
              <div className="draft-list__actions">
                <Link className="button button--small" to={draftPath(draft)}>
                  Continue
                </Link>
                <button
                  type="button"
                  className="button button--secondary button--small"
                  onClick={(event) => removeDraft(event, draft)}
                >
                  Discard
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default DraftsPage
