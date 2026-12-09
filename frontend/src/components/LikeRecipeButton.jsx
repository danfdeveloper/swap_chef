import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, likeRecipe, unlikeRecipe } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import {
  resolveLikeCount,
  resolveLiked,
  toggleStoredLike,
} from '../data/recipeLikes'

/**
 * Like / unlike a recipe. Recipes from the API are liked on the server
 * (PUT/DELETE /api/recipes/:id/like); mock recipes keep the like in this browser.
 * @param {{
 *   recipe: { id: number|string, likeCount?: number, likedByMe?: boolean },
 *   className?: string,
 *   onChange?: (state: { liked: boolean, count: number }) => void,
 * }} props
 */
function LikeRecipeButton({ recipe, className = 'button button--secondary', onChange }) {
  const { user, isAuthenticated, loading: authLoading } = useAuth()
  const [liked, setLiked] = useState(() => resolveLiked(recipe, user?.id))
  const [count, setCount] = useState(() => resolveLikeCount(recipe))
  const [showLoginPrompt, setShowLoginPrompt] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setLiked(resolveLiked(recipe, user?.id))
    setCount(resolveLikeCount(recipe))
    setShowLoginPrompt(false)
  }, [recipe, user?.id])

  async function handleToggle() {
    if (authLoading || saving) return
    if (!isAuthenticated) {
      setShowLoginPrompt(true)
      return
    }
    setShowLoginPrompt(false)
    setError('')

    // Only API recipes have a likeCount; mock recipes are liked in this browser.
    if (typeof recipe.likeCount !== 'number') {
      const next = toggleStoredLike(user.id, recipe.id)
      setLiked(next.liked)
      setCount(next.count)
      onChange?.(next)
      return
    }

    setSaving(true)
    try {
      const data = liked ? await unlikeRecipe(recipe.id) : await likeRecipe(recipe.id)
      const next = { liked: data.likedByMe, count: data.likeCount }
      setLiked(next.liked)
      setCount(next.count)
      onChange?.(next)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your like. Is the backend running?')
    } finally {
      setSaving(false)
    }
  }

  return (
    <span className="like-control">
      <button
        type="button"
        className={`${className}${liked ? ' is-pressed' : ''}`}
        onClick={handleToggle}
        aria-pressed={liked}
        disabled={authLoading || saving}
      >
        {liked ? '♥ Liked' : '♡ Like'}
        {count > 0 ? ` · ${count}` : ''}
      </button>
      {showLoginPrompt ? (
        <span className="like-control__status muted" role="status">
          <Link to="/login" state={{ from: `/recipes/${recipe.id}` }}>
            Log in
          </Link>{' '}
          to like this recipe.
        </span>
      ) : null}
      {error ? (
        <span className="like-control__status field-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  )
}

export default LikeRecipeButton
