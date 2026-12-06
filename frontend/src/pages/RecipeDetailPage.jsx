import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, deleteRecipe, forkRecipe, getRecipe } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import LoadingBlock from '../components/LoadingBlock'
import ServingScaler, {
  computeServingScale,
  formatScaledQuantity,
} from '../components/ServingScaler'
import FoodArt from '../components/FoodArt'
import ShareRecipeButton from '../components/ShareRecipeButton'
import StatusBanner from '../components/StatusBanner'
import { getRecipeById } from '../data/mockRecipes'
import { clearRecipeImage, getRecipeImage } from '../data/recipeImages'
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

function RecipeDetailPage() {
  const { id } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedVersion = searchParams.get('version')
  const navigate = useNavigate()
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
  const [recipeImage, setRecipeImageState] = useState(null)
  const [visibility, setVisibility] = useState(VISIBILITY.PUBLIC)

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
        const mock = getRecipeById(id)
        if (mock) {
          const versionNumber = requestedVersion ? Number(requestedVersion) : mock.version
          setRecipe({
            ...mock,
            version: Number.isFinite(versionNumber) ? versionNumber : mock.version,
          })
          setSource('mock')
          if (error instanceof ApiError && error.status === 501) {
            setErrorMessage('Recipe detail API is not implemented yet — showing mock data.')
          } else if (error instanceof TypeError) {
            setErrorMessage('Could not reach the API — showing mock data.')
          } else if (!(error instanceof ApiError && error.status === 404)) {
            setErrorMessage(`${error.message || 'Failed to load recipe'} — showing mock data.`)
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
    setRecipeImageState(getRecipeImage(id))
  }, [id, recipe])

  useEffect(() => {
    setVisibility(recipe ? resolveVisibility(recipe) : VISIBILITY.PUBLIC)
  }, [recipe])

  function toggleVisibility() {
    if (!recipe || !isAuthor) return
    const next =
      visibility === VISIBILITY.PRIVATE ? VISIBILITY.PUBLIC : VISIBILITY.PRIVATE
    setStoredVisibility(recipe.id, next)
    setVisibility(next)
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
      navigate('/', { replace: true })
    } catch (error) {
      if (error instanceof ApiError && (error.status === 501 || error.status === 404)) {
        setDeleteError(
          'Delete is ready in the UI, but the API route is not available yet.',
        )
      } else {
        setDeleteError(
          error instanceof ApiError
            ? error.message
            : 'Could not delete this recipe. Is the backend running?',
        )
      }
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
              ? ` · forked from ${recipe.parent.title} (v${recipe.parent.version})`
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
          >
            {isPrivate ? 'Make public' : 'Make private'}
          </button>
        )}
        {recipe.parent && (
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
          <Link to={`/recipes/${recipe.parent.recipeId}`}>
            {recipe.parent.title} (version {recipe.parent.version})
          </Link>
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
