import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, getRecipe, isApiUnavailable, listRecipes, resolveImageUrl } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import FoodArt, { FoodCluster } from '../components/FoodArt'
import LoadingBlock from '../components/LoadingBlock'
import StatusBanner from '../components/StatusBanner'
import { getBrowseRecipes } from '../data/mockRecipes'
import { getRecipeImage } from '../data/recipeImages'
import { resolveLikeCount, resolveLiked } from '../data/recipeLikes'
import {
  VISIBILITY,
  canViewRecipe,
  resolveVisibility,
} from '../data/recipeVisibility'

const PLACEHOLDER_ART = ['tomato', 'bowl', 'lemon', 'carrot', 'pot', 'herb', 'leaf', 'spoon']

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'shortest', label: 'Shortest time' },
  { value: 'forks', label: 'Most forks' },
  { value: 'likes', label: 'Most likes' },
]

function totalMinutes(recipe) {
  const prep = Number(recipe.prepMinutes)
  const cook = Number(recipe.cookMinutes)
  if (!Number.isFinite(prep) || !Number.isFinite(cook)) return null
  return prep + cook
}

function matchesQuery(recipe, query) {
  if (!query) return true
  const haystack = [recipe.title, recipe.author?.username]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term))
}

function sortRecipes(list, sortBy) {
  const next = [...list]
  next.sort((a, b) => {
    if (sortBy === 'oldest') {
      return new Date(a.createdAt) - new Date(b.createdAt) || a.id - b.id
    }
    if (sortBy === 'forks') {
      return (b.forkCount ?? 0) - (a.forkCount ?? 0) || new Date(b.createdAt) - new Date(a.createdAt)
    }
    if (sortBy === 'likes') {
      return resolveLikeCount(b) - resolveLikeCount(a) || new Date(b.createdAt) - new Date(a.createdAt)
    }
    if (sortBy === 'shortest') {
      const aTime = totalMinutes(a)
      const bTime = totalMinutes(b)
      if (aTime == null && bTime == null) return new Date(b.createdAt) - new Date(a.createdAt)
      if (aTime == null) return 1
      if (bTime == null) return -1
      return aTime - bTime || new Date(b.createdAt) - new Date(a.createdAt)
    }
    return new Date(b.createdAt) - new Date(a.createdAt) || b.id - a.id
  })
  return next
}

async function withTimes(recipes) {
  return Promise.all(
    recipes.map(async (recipe) => {
      if (recipe.prepMinutes != null && recipe.cookMinutes != null) return recipe
      try {
        const data = await getRecipe(recipe.id)
        return {
          ...recipe,
          prepMinutes: data.recipe.prepMinutes,
          cookMinutes: data.recipe.cookMinutes,
        }
      } catch {
        return recipe
      }
    }),
  )
}

function BrowsePage() {
  const { user, isAuthenticated } = useAuth()
  // Re-read when Browse remounts after liking on a detail page.
  const [likeTick, setLikeTick] = useState(0)
  useEffect(() => {
    const onFocus = () => setLikeTick((n) => n + 1)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])
  const [recipes, setRecipes] = useState([])
  const [source, setSource] = useState('loading')
  const [errorMessage, setErrorMessage] = useState('')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('newest')

  useEffect(() => {
    let cancelled = false

    async function load() {
      setSource('loading')
      try {
        const data = await listRecipes()
        if (cancelled) return
        const enriched = await withTimes(data.recipes ?? [])
        if (cancelled) return
        setRecipes(enriched)
        setSource('api')
        setErrorMessage('')
      } catch (error) {
        if (cancelled) return
        // Mock data only when the API can't be reached.
        if (!isApiUnavailable(error)) {
          setRecipes([])
          setSource('error')
          setErrorMessage(error.message || 'Failed to load recipes.')
          return
        }
        setRecipes(getBrowseRecipes())
        setSource('mock')
        if (error instanceof ApiError && error.status === 501) {
          setErrorMessage('Recipe list API is not implemented yet — showing mock data.')
        } else if (error instanceof TypeError) {
          setErrorMessage(
            'Could not reach the API — showing mock data. Start the backend on port 3000 when ready.',
          )
        } else {
          setErrorMessage(
            `${error.message || 'Failed to load recipes'} — showing mock data.`,
          )
        }
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [])

  // Private recipes are only listed for their author.
  const viewable = useMemo(
    () => recipes.filter((recipe) => canViewRecipe(recipe, user)),
    [recipes, user],
  )

  const visible = useMemo(() => {
    void likeTick
    const filtered = viewable.filter((recipe) => matchesQuery(recipe, search.trim()))
    return sortRecipes(filtered, sortBy)
  }, [viewable, search, sortBy, likeTick])

  return (
    <section className="page page--browse">
      <header className="hero-panel">
        <div className="hero-panel__top">
          <div>
            <h1>Publish, Fork, and Get Cooking</h1>
            <p className="page-lede">
              Search by title or author, then sort by date, total time, or forks.
            </p>
          </div>
          <FoodCluster kinds={['pot', 'tomato', 'leaf']} size={48} className="hero-panel__art" />
        </div>
        <div className="hero-panel__actions">
          <Link
            className="button button--cta"
            to={isAuthenticated ? '/recipes/new' : '/login'}
            state={!isAuthenticated ? { from: '/recipes/new' } : undefined}
          >
            {isAuthenticated ? 'Publish recipe' : 'Log in to publish'}
          </Link>
          <Link className="button button--secondary" to={isAuthenticated ? '/drafts' : '/register'}>
            {isAuthenticated ? 'My drafts' : 'Create an account'}
          </Link>
        </div>
      </header>

      {source === 'loading' && <LoadingBlock label="Loading recipes…" />}
      <StatusBanner>{errorMessage}</StatusBanner>

      {source !== 'loading' && (
        <div className="browse-toolbar panel">
          <label className="search-bar">
            <span className="visually-hidden">Search by title or author</span>
            <span className="search-bar__icon" aria-hidden="true">
              ⌕
            </span>
            <input
              type="search"
              name="q"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search recipes or authors…"
              autoComplete="off"
            />
          </label>
          <label className="sort-bar">
            <span className="sort-bar__label">Sort</span>
            <select
              name="sort"
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value)}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {source !== 'loading' && (
        <div className="section-heading">
          <h2>New recipes</h2>
          <p className="muted">{visible.length} shown</p>
        </div>
      )}

      {source !== 'loading' && viewable.length === 0 ? (
        <div className="empty-state panel">
          <h2>No recipes yet</h2>
          <p className="muted">Be the first to publish something the team can fork.</p>
          <Link className="button button--cta" to={isAuthenticated ? '/recipes/new' : '/register'}>
            {isAuthenticated ? 'Publish a recipe' : 'Create an account'}
          </Link>
        </div>
      ) : source !== 'loading' && visible.length === 0 ? (
        <div className="empty-state panel">
          <h2>No matches</h2>
          <p className="muted">Try a different title or author name.</p>
          <button type="button" className="button button--secondary" onClick={() => setSearch('')}>
            Clear search
          </button>
        </div>
      ) : source !== 'loading' ? (
        <ul className="recipe-grid">
          {visible.map((recipe) => {
            // Photos come from the API; the browser copy is only for mock data.
            const image =
              source === 'api' ? resolveImageUrl(recipe.imageUrl) : getRecipeImage(recipe.id)
            const minutes = totalMinutes(recipe)
            const likes = resolveLikeCount(recipe)
            const liked = resolveLiked(recipe, user?.id)
            return (
              <li key={recipe.id} className="recipe-card">
                <Link to={`/recipes/${recipe.id}`} className="recipe-card__link">
                  <div className="recipe-card__media">
                    {image ? (
                      <img src={image} alt="" loading="lazy" />
                    ) : (
                      <div className="recipe-card__placeholder" aria-hidden="true">
                        <FoodArt
                          kind={PLACEHOLDER_ART[recipe.id % PLACEHOLDER_ART.length]}
                          size={52}
                        />
                      </div>
                    )}
                  </div>
                  <div className="recipe-card__meta">
                    {resolveVisibility(recipe) === VISIBILITY.PRIVATE ? (
                      <span className="chip chip--private">🔒 Private</span>
                    ) : null}
                    {minutes != null ? <span className="chip">{minutes} min</span> : null}
                    <span className="chip chip--soft">
                      {recipe.forkCount} {recipe.forkCount === 1 ? 'fork' : 'forks'}
                    </span>
                    <span className={`chip chip--soft${liked ? ' chip--liked' : ''}`}>
                      {liked ? '♥' : '♡'} {likes}
                    </span>
                  </div>
                  <h3 className="recipe-card__title">{recipe.title}</h3>
                  <p className="recipe-card__author">by {recipe.author.username}</p>
                </Link>
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}

export default BrowsePage
