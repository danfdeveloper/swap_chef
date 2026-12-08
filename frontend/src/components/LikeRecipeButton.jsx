import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import {
  resolveLikeCount,
  resolveLiked,
  toggleStoredLike,
} from '../data/recipeLikes'

/**
 * Like / unlike a recipe. Stored in this browser until the API supports likes.
 * @param {{
 *   recipe: { id: number|string, likeCount?: number, liked?: boolean },
 *   className?: string,
 *   onChange?: (state: { liked: boolean, count: number }) => void,
 * }} props
 */
function LikeRecipeButton({ recipe, className = 'button button--secondary', onChange }) {
  const { user, isAuthenticated, loading: authLoading } = useAuth()
  const [liked, setLiked] = useState(() => resolveLiked(recipe, user?.id))
  const [count, setCount] = useState(() => resolveLikeCount(recipe))
  const [showLoginPrompt, setShowLoginPrompt] = useState(false)

  useEffect(() => {
    setLiked(resolveLiked(recipe, user?.id))
    setCount(resolveLikeCount(recipe))
    setShowLoginPrompt(false)
  }, [recipe, user?.id])

  function handleToggle() {
    if (authLoading) return
    if (!isAuthenticated) {
      setShowLoginPrompt(true)
      return
    }
    const next = toggleStoredLike(user.id, recipe.id)
    setLiked(next.liked)
    setCount(next.count)
    setShowLoginPrompt(false)
    onChange?.(next)
  }

  return (
    <span className="like-control">
      <button
        type="button"
        className={`${className}${liked ? ' is-pressed' : ''}`}
        onClick={handleToggle}
        aria-pressed={liked}
        disabled={authLoading}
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
    </span>
  )
}

export default LikeRecipeButton
