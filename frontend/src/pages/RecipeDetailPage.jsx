import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ApiError,
  deleteRecipe,
  forkRecipe,
  getRecipe,
  isApiUnavailable,
  resolveImageUrl,
  updateRecipe,
} from '../api/client'
import { useAuth } from '../auth/AuthContext'
import LoadingBlock from '../components/LoadingBlock'
import ServingScaler, {
  computeServingScale,
  formatScaledQuantity,
} from '../components/ServingScaler'
import FoodArt from '../components/FoodArt'
import LikeRecipeButton from '../components/LikeRecipeButton'
import ShareRecipeButton from '../components/ShareRecipeButton'
import StatusBanner from '../components/StatusBanner'
import { getRecipeById } from '../data/mockRecipes'
import { clearRecipeImage, getRecipeImage } from '../data/recipeImages'
import { clearStoredLikes, resolveLikeCount } from '../data/recipeLikes'
import {
  VISIBILITY,
  clearStoredVisibility,
  resolveVisibility,
  setStoredVisibility,
} from '../data/recipeVisibility'

function formatIngredient(ingredient, scale = 1) {
  const quantity = formatScaledQuantity(ingredient.quantity, scale)
  const unit = ingredient.unit ? ` ${ingredient.unit}` : ''
  return `${quantity}${unit} ${ingredient.name}`
}

/** The API hides the title of a parent that was deleted or is private to someone else. */
function parentLabel(parent) {
  if (parent.deleted) return 'a deleted recipe'
  return parent.title ?? 'a private recipe'
}

function RecipeDetailPage() {
  const { id } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedVersion = searchParams.get('version')
  const navigate = useNavigate()
  // Set by the editor when the recipe saved but its photo didn't.
  const photoError = useLocation().state?.photoError
  const { user, isAuthenticated, loading: authLoading } = useAuth()

  const [recipe, setRecipe] = useState(null)
  const [source, setSource] = useState('loading')
  const [errorMessage, setErrorMessage] = useState('')
  const [forkError, setForkError] = useState('')
  const [forking, setForking] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [showLoginPrompt, setShowLoginPrompt] = useState(false)
  const [baseServings, setBaseServings] = useState('4')
  const [desiredServings, setDesiredServings] = useState('4')
  const [visibility, setVisibility] = useState(VISIBILITY.PUBLIC)
  const [savingVisibility, setSavingVisibility] = useState(false)
  const [visibilityError, setVisibilityError] = useState('')
  const [likeCount, setLikeCount] = useState(0)

  useEffect(() => {
    let cancelled = false

    async function load() {
      setSource('loading')
      setErrorMessage('')
      setForkError('')
      setShowLoginPrompt(false)

      try {
        const data = await getRecipe(id, requestedVersion ?? undefined)
        if (cancelled) return
        setRecipe(data.recipe)
        setSource('api')
      } catch (error) {
        if (cancelled) return
        // Private (403) or deleted (410): show the notice, never mock data.
        if (error instanceof ApiError && (error.status === 403 || error.status === 410)) {
          setRecipe(null)
          setSource(error.status === 403 ? 'private' : 'deleted')
          return
        }
        // Mock data only when the API can't be reached, never for a real answer like 404.
        const mock = isApiUnavailable(error) ? getRecipeById(id) : null
        if (mock) {
          const versionNumber = requestedVersion ? Number(requestedVersion) : mock.version
          setRecipe({
            ...mock,
            version: Number.isFinite(versionNumber) ? versionNumber : mock.version,
          })
          setSource('mock')
          if (error instanceof ApiError && error.status === 501) {
            setErrorMessage('Recipe detail API is not implemented yet — showing mock data.')
          } else {
            setErrorMessage('Could not reach the API — showing mock data.')
          }
        } else {
          setRecipe(null)
          setSource('missing')
          setErrorMessage(
            error instanceof ApiError ? error.message : 'Recipe not found.',
          )
        }
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [id, requestedVersion])

  const isAuthor = Boolean(user && recipe && user.id === recipe.author.id)
  // Photos come from the API; the browser copy is only for mock data.
  const recipeImage = source === 'api' ? resolveImageUrl(recipe?.imageUrl) : getRecipeImage(id)
  const viewingHistorical =
    recipe &&
    recipe.versions?.length > 0 &&
    Number(requestedVersion) > 0 &&
    Number(requestedVersion) !== recipe.versions[recipe.versions.length - 1]?.version
  const servingScale = useMemo(
    () => computeServingScale(baseServings, desiredServings),
    [baseServings, desiredServings],
  )

  useEffect(() => {
    setBaseServings('4')
    setDesiredServings('4')
  }, [id, requestedVersion])

  useEffect(() => {
    setVisibility(recipe ? resolveVisibility(recipe) : VISIBILITY.PUBLIC)
  }, [recipe])

  useEffect(() => {
    setLikeCount(recipe ? resolveLikeCount(recipe) : 0)
  }, [recipe])

  async function toggleVisibility() {
    if (!recipe || !isAuthor) return
    const next =
      visibility === VISIBILITY.PRIVATE ? VISIBILITY.PUBLIC : VISIBILITY.PRIVATE
    if (source !== 'api') {
      // Mock data has no server copy, so keep the choice in this browser.
      setStoredVisibility(recipe.id, next)
      setVisibility(next)
      return
    }
    setVisibilityError('')
    setSavingVisibility(true)
    try {
      const data = await updateRecipe(recipe.id, { visibility: next })
      setRecipe((current) => ({ ...current, visibility: data.recipe.visibility }))
    } catch (error) {
      setVisibilityError(error.message || 'Could not change who can see this recipe.')
    } finally {
      setSavingVisibility(false)
    }
  }

  async function handleDelete() {
    setDeleteError('')
    if (!recipe || !isAuthor) return
    const ok = window.confirm(
      `Delete “${recipe.title}”? This cannot be undone.`,
    )
    if (!ok) return

    setDeleting(true)
    try {
      await deleteRecipe(recipe.id)
      clearRecipeImage(recipe.id)
      clearStoredVisibility(recipe.id)
      clearStoredLikes(recipe.id)
      navigate('/', { replace: true })
    } catch (error) {
      setDeleteError(
        error instanceof ApiError
          ? error.message
          : 'Could not delete this recipe. Is the backend running?',
      )
    } finally {
      setDeleting(false)
    }
  }

  async function handleFork() {
    setForkError('')
    if (authLoading) return

    if (!isAuthenticated) {
      setShowLoginPrompt(true)
      return
    }

    setForking(true)
    try {
      // Fork exactly the version on screen (latest, or the one picked from history).
      const data = await forkRecipe(id, recipe.version)
      navigate(`/recipes/${data.recipe.id}/edit`, {
        state: { fromFork: true, parentTitle: recipe.title },
      })
    } catch (error) {
      if (source === 'mock' && recipe) {
        // Local fallback so the editor reuse flow can be demoed without the fork API.
        navigate('/recipes/new', {
          state: {
            forkDraft: {
              title: `${recipe.title} (fork)`,
              description: recipe.description,
              prepMinutes: recipe.prepMinutes,
              cookMinutes: recipe.cookMinutes,
              ingredients: recipe.ingredients,
              steps: recipe.steps,
              parent: {
                recipeId: recipe.id,
                version: recipe.version,
                title: recipe.title,
              },
            },
          },
        })
        return
      }

      setForkError(
        error instanceof ApiError
          ? error.message
          : 'Could not fork this recipe. Is the backend running?',
      )
    } finally {
      setForking(false)
    }
  }

  function selectVersion(versionNumber) {
    const latest = recipe?.versions?.[recipe.versions.length - 1]?.version
    if (latest != null && versionNumber === latest) {
      setSearchParams({})
    } else {
      setSearchParams({ version: String(versionNumber) })
    }
  }

  if (source === 'loading') {
    return (
      <section className="page">
        <LoadingBlock label="Loading recipe…" />
      </section>
    )
  }

  if (source === 'private' || source === 'deleted') {
    return (
      <section className="page page--narrow">
        <div className="empty-state panel">
          <h2>{source === 'private' ? 'This recipe is private' : 'This recipe was deleted'}</h2>
          <p className="muted">
            {source === 'private'
              ? 'Only its author can view it.'
              : 'Its author deleted it. Forks of it are still available.'}
          </p>
          <Link className="button button--secondary" to="/">
            Back to browse
          </Link>
        </div>
      </section>
    )
  }

  if (!recipe) {
    return (
      <section className="page">
        <header className="page-header">
          <h1>Recipe not found</h1>
          <p className="page-lede">{errorMessage || 'No recipe with that id.'}</p>
        </header>
        <p>
          <Link className="button button--secondary" to="/">
            Back to browse
          </Link>
        </p>
      </section>
    )
  }

  const isPrivate = visibility === VISIBILITY.PRIVATE

  if (isPrivate && !isAuthor) {
    if (authLoading) {
      return (
        <section className="page">
          <LoadingBlock label="Checking access…" />
        </section>
      )
    }
    return (
      <section className="page page--narrow">
        <div className="empty-state panel">
          <h2>This recipe is private</h2>
          <p className="muted">Only its author can view it.</p>
          <Link className="button button--secondary" to="/">
            Back to browse
          </Link>
        </div>
      </section>
    )
  }

  const totalTime = Number(recipe.prepMinutes) + Number(recipe.cookMinutes)

  return (
    <section className="page page--detail">
      <header className="detail-hero panel">
        <div className="detail-hero__media">
          {recipeImage ? (
            <img
              className="recipe-hero-image"
              src={recipeImage}
              alt={`Photo for ${recipe.title}`}
            />
          ) : (
            <div className="recipe-hero-fallback" aria-hidden="true">
              <FoodArt kind="bowl" size={110} />
            </div>
          )}
        </div>
        <div className="detail-hero__copy">
          <p className="eyebrow">
            Version {recipe.version}
            {recipe.parent
              ? ` · forked from ${parentLabel(recipe.parent)} (v${recipe.parent.version})`
              : ' · original recipe'}
          </p>
          <h1>{recipe.title}</h1>
          <p className="page-lede">{recipe.description}</p>
          <div className="chip-row">
            <span className={`chip ${isPrivate ? 'chip--private' : 'chip--public'}`}>
              {isPrivate ? '🔒 Private' : 'Public'}
            </span>
            <span className="chip">by {recipe.author.username}</span>
            <span className="chip">{totalTime} min</span>
            <span className="chip chip--soft">
              {recipe.forkCount} {recipe.forkCount === 1 ? 'fork' : 'forks'}
            </span>
            <span className="chip chip--soft">
              {likeCount} {likeCount === 1 ? 'like' : 'likes'}
            </span>
            <span className="chip chip--soft">
              prep {recipe.prepMinutes} · cook {recipe.cookMinutes}
            </span>
          </div>
        </div>
        <StatusBanner>{errorMessage}</StatusBanner>
        {viewingHistorical && (
          <StatusBanner>
            Viewing a historical version. Forking copies this exact version when the API is available.
          </StatusBanner>
        )}
      </header>

      <div className="action-row">
        <button type="button" className="button button--cta" onClick={handleFork} disabled={forking}>
          {forking ? 'Forking…' : 'Fork recipe'}
        </button>
        <LikeRecipeButton
          recipe={recipe}
          onChange={({ count }) => setLikeCount(count)}
        />
        {isAuthor && (
          <Link className="button button--secondary" to={`/recipes/${recipe.id}/edit`}>
            Edit recipe
          </Link>
        )}
        {!isPrivate && <ShareRecipeButton title={recipe.title} />}
        {isAuthor && (
          <button
            type="button"
            className="button button--secondary"
            onClick={toggleVisibility}
            disabled={savingVisibility}
          >
            {savingVisibility ? 'Saving…' : isPrivate ? 'Make public' : 'Make private'}
          </button>
        )}
        {recipe.parent && !recipe.parent.deleted && (
          <Link className="button button--secondary" to={`/recipes/${recipe.id}/compare`}>
            Compare with parent
          </Link>
        )}
        <Link className="button button--secondary" to={`/recipes/${recipe.id}/lineage`}>
          Family tree
        </Link>
        {isAuthor && (
          <button
            type="button"
            className="button button--danger"
            onClick={handleDelete}
            disabled={deleting}
          >
            {deleting ? 'Deleting…' : 'Delete recipe'}
          </button>
        )}
      </div>

      {photoError && (
        <div className="form-alert" role="alert">
          <p className="form-alert__message">
            The recipe was saved, but its photo wasn't: {photoError} Edit the recipe to try again.
          </p>
        </div>
      )}

      {visibilityError && (
        <div className="form-alert" role="alert">
          <p className="form-alert__message">{visibilityError}</p>
        </div>
      )}

      {deleteError && (
        <div className="form-alert" role="alert">
          <p className="form-alert__message">{deleteError}</p>
        </div>
      )}

      {showLoginPrompt && (
        <div className="banner banner--warn" role="status">
          <p>
            Log in to fork this recipe.{' '}
            <Link to="/login" state={{ from: `/recipes/${recipe.id}` }}>
              Log in
            </Link>{' '}
            or{' '}
            <Link to="/register" state={{ from: `/recipes/${recipe.id}` }}>
              register
            </Link>
            .
          </p>
        </div>
      )}

      {forkError && (
        <div className="form-alert" role="alert">
          <p className="form-alert__message">{forkError}</p>
        </div>
      )}

      {recipe.parent && (
        <p className="parent-link">
          Parent:{' '}
          {recipe.parent.deleted ? (
            `${parentLabel(recipe.parent)} (version ${recipe.parent.version})`
          ) : (
            <Link to={`/recipes/${recipe.parent.recipeId}`}>
              {parentLabel(recipe.parent)} (version {recipe.parent.version})
            </Link>
          )}
        </p>
      )}

      <div className="detail-grid">
        <section>
          <h2>Ingredients</h2>
          <ServingScaler
            baseServings={baseServings}
            desiredServings={desiredServings}
            onBaseChange={setBaseServings}
            onDesiredChange={setDesiredServings}
            scale={servingScale}
          />
          <ul className="plain-list">
            {recipe.ingredients.map((ingredient) => (
              <li key={`${ingredient.name}-${ingredient.unit}-${ingredient.quantity}`}>
                {formatIngredient(ingredient, servingScale)}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2>Steps</h2>
          <ol className="step-list">
            {recipe.steps.map((step, index) => (
              <li key={`${index}-${step.slice(0, 24)}`}>{step}</li>
            ))}
          </ol>
        </section>
      </div>

      <section className="version-history">
        <h2>Version history</h2>
        <p className="muted">
          Select a version to view its ingredients and steps
          {source === 'api' ? ' (loaded via ?version=).' : ' (mock list).'}
        </p>
        <ul className="plain-list version-list">
          {[...(recipe.versions ?? [])]
            .slice()
            .reverse()
            .map((version) => {
              const active = version.version === recipe.version
              return (
                <li key={version.version}>
                  <button
                    type="button"
                    className={`version-link${active ? ' version-link--active' : ''}`}
                    onClick={() => selectVersion(version.version)}
                  >
                    Version {version.version}
                    {active ? ' (showing)' : ''} —{' '}
                    {new Date(version.createdAt).toLocaleString()}
                  </button>
                </li>
              )
            })}
        </ul>
      </section>
    </section>
  )
}

export default RecipeDetailPage
