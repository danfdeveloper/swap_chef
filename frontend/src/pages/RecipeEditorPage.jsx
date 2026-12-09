import { useEffect, useMemo, useState } from 'react'
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import {
  ApiError,
  deleteRecipeImage,
  getRecipe,
  importRecipeFromUrl,
  isApiUnavailable,
  linkRecipeImage,
  publishRecipe,
  resolveImageUrl,
  updateRecipe,
  uploadRecipeImage,
} from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { FoodCluster } from '../components/FoodArt'
import FormErrors from '../components/FormErrors'
import LoadingBlock from '../components/LoadingBlock'
import StatusBanner from '../components/StatusBanner'
import {
  clearDraft,
  draftKeyForEdit,
  getDraft,
  newCreateDraftKey,
  saveDraft,
} from '../data/drafts'
import { getRecipeById } from '../data/mockRecipes'
import {
  clearRecipeImage,
  fileToDataUrl,
  getRecipeImage,
  setRecipeImage,
} from '../data/recipeImages'
import {
  VISIBILITY,
  getStoredVisibility,
  resolveVisibility,
  setStoredVisibility,
} from '../data/recipeVisibility'
import { INGREDIENT_UNITS } from '../data/shapes'

function emptyIngredient() {
  return { quantity: '', unit: 'tsp', name: '' }
}

function toFormIngredients(list) {
  if (!list?.length) return [emptyIngredient()]
  return list.map((ingredient) => ({
    quantity: String(ingredient.quantity ?? ''),
    unit: ingredient.unit ?? '',
    name: ingredient.name ?? '',
  }))
}

function toFormSteps(list) {
  if (!list?.length) return ['']
  return list.map((step) => step)
}

function applyRecipeToForm(recipe, setters) {
  setters.setTitle(recipe.title ?? '')
  setters.setDescription(recipe.description ?? '')
  setters.setPrepMinutes(String(recipe.prepMinutes ?? 0))
  setters.setCookMinutes(String(recipe.cookMinutes ?? 0))
  setters.setIngredients(toFormIngredients(recipe.ingredients))
  setters.setSteps(toFormSteps(recipe.steps))
}

function RecipeEditorPage() {
  const { id } = useParams()
  const isEditMode = Boolean(id)
  const { user, isAuthenticated, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const forkDraft = location.state?.forkDraft
  const fromFork = Boolean(location.state?.fromFork)
  const parentTitle = location.state?.parentTitle
  const resumeDraftKey =
    searchParams.get('draft') || location.state?.draftKey || null

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [prepMinutes, setPrepMinutes] = useState('10')
  const [cookMinutes, setCookMinutes] = useState('20')
  const [ingredients, setIngredients] = useState([emptyIngredient()])
  const [steps, setSteps] = useState([''])
  const [submitting, setSubmitting] = useState(false)
  const [loadingRecipe, setLoadingRecipe] = useState(isEditMode)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [forkBanner, setForkBanner] = useState('')
  const [draftMessage, setDraftMessage] = useState('')
  const [imagePreview, setImagePreview] = useState(null)
  // The photo the server already has for this recipe, so saving only uploads a change.
  const [savedImage, setSavedImage] = useState(null)
  const [imageUrlInput, setImageUrlInput] = useState('')
  const [importUrl, setImportUrl] = useState('')
  const [importing, setImporting] = useState(false)
  const [importMessage, setImportMessage] = useState('')
  const [visibility, setVisibility] = useState(VISIBILITY.PUBLIC)
  const [activeDraftKey, setActiveDraftKey] = useState(
    resumeDraftKey ?? (isEditMode ? draftKeyForEdit(id) : null),
  )

  const unitOptions = useMemo(
    () => [
      { value: '', label: '(none / counted)' },
      ...INGREDIENT_UNITS.map((unit) => ({ value: unit, label: unit })),
    ],
    [],
  )

  useEffect(() => {
    if (!forkDraft) return
    applyRecipeToForm(forkDraft, {
      setTitle,
      setDescription,
      setPrepMinutes,
      setCookMinutes,
      setIngredients,
      setSteps,
    })
    if (forkDraft.parent) {
      setForkBanner(
        `Editing a fork draft of ${forkDraft.parent.title} (v${forkDraft.parent.version}). Finalizing creates a new recipe once the API is ready.`,
      )
    }
  }, [forkDraft])

  useEffect(() => {
    if (fromFork && parentTitle) {
      setForkBanner(`Fork of “${parentTitle}” loaded. Save edits to create a new version when the API is ready.`)
    }
  }, [fromFork, parentTitle])

  useEffect(() => {
    if (!isEditMode) {
      setLoadingRecipe(false)
      return undefined
    }

    let cancelled = false

    async function load() {
      setLoadingRecipe(true)
      setLoadError('')
      try {
        const data = await getRecipe(id)
        if (cancelled) return
        applyRecipeToForm(data.recipe, {
          setTitle,
          setDescription,
          setPrepMinutes,
          setCookMinutes,
          setIngredients,
          setSteps,
        })
        const serverImage = resolveImageUrl(data.recipe.imageUrl)
        setSavedImage(serverImage)
        // A photo saved only in this browser (before photos were stored on the server) is
        // loaded so that saving uploads it.
        const existingImage = serverImage ?? getRecipeImage(id)
        if (existingImage) setImagePreview(existingImage)
        setVisibility(resolveVisibility(data.recipe))
      } catch (err) {
        if (cancelled) return
        // Mock data only when the API can't be reached, never for a real answer like 404.
        const mock = isApiUnavailable(err) ? getRecipeById(id) : null
        if (mock) {
          applyRecipeToForm(mock, {
            setTitle,
            setDescription,
            setPrepMinutes,
            setCookMinutes,
            setIngredients,
            setSteps,
          })
          const existingImage = getRecipeImage(id)
          if (existingImage) setImagePreview(existingImage)
          setVisibility(getStoredVisibility(id))
          setLoadError(
            err instanceof ApiError && err.status === 501
              ? 'Edit API is not implemented yet — loaded mock recipe into the editor.'
              : 'Could not reach the API — loaded mock recipe into the editor.',
          )
        } else {
          setLoadError(err instanceof ApiError ? err.message : 'Recipe not found.')
        }
      } finally {
        if (!cancelled) setLoadingRecipe(false)
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [id, isEditMode])

  // Only load a draft when opened from My drafts (location.state.draftKey).
  useEffect(() => {
    if (!resumeDraftKey || !user || authLoading || loadingRecipe || forkDraft) return

    const existing = getDraft(user.id, resumeDraftKey)
    if (!existing) {
      setDraftMessage('That draft was not found. Starting a blank form.')
      return
    }

    applyRecipeToForm(existing, {
      setTitle,
      setDescription,
      setPrepMinutes,
      setCookMinutes,
      setIngredients,
      setSteps,
    })
    if (existing.image) setImagePreview(existing.image)
    else {
      const stored = getRecipeImage(resumeDraftKey)
      if (stored) setImagePreview(stored)
    }
    if (existing.visibility === VISIBILITY.PRIVATE) setVisibility(VISIBILITY.PRIVATE)
    else if (existing.visibility === VISIBILITY.PUBLIC) setVisibility(VISIBILITY.PUBLIC)
    setActiveDraftKey(resumeDraftKey)
    setDraftMessage(
      `Resumed draft saved ${new Date(existing.savedAt).toLocaleString()}. Keep editing, then finalize when ready.`,
    )
  }, [resumeDraftKey, user, authLoading, loadingRecipe, forkDraft])

  async function handleImageFileChange(event) {
    const file = event.target.files?.[0]
    if (!file) return
    // Same rules as the server.
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setFieldErrors((prev) => ({ ...prev, image: 'Choose a JPG, PNG, WebP, or GIF image.' }))
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setFieldErrors((prev) => ({ ...prev, image: 'Photos must be 2 MB or smaller.' }))
      return
    }
    try {
      const dataUrl = await fileToDataUrl(file)
      setImagePreview(dataUrl)
      setImageUrlInput('')
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next.image
        return next
      })
    } catch {
      setFieldErrors((prev) => ({ ...prev, image: 'Could not read that image file.' }))
    }
  }

  function handleApplyImageUrl() {
    const url = imageUrlInput.trim()
    if (!url) {
      setFieldErrors((prev) => ({ ...prev, image: 'Paste an image URL first.' }))
      return
    }
    setImagePreview(url)
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.image
      return next
    })
  }

  function handleClearImage() {
    setImagePreview(null)
    setImageUrlInput('')
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.image
      return next
    })
  }

  async function handleImportFromUrl() {
    const url = importUrl.trim()
    if (!url) {
      setFieldErrors((prev) => ({
        ...prev,
        importUrl: 'Paste a recipe link first.',
      }))
      return
    }

    setImporting(true)
    setImportMessage('')
    setError(null)
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.importUrl
      return next
    })

    try {
      const data = await importRecipeFromUrl(url)
      const draft = data.draft
      applyRecipeToForm(draft, {
        setTitle,
        setDescription,
        setPrepMinutes,
        setCookMinutes,
        setIngredients,
        setSteps,
      })
      if (draft.imageUrl) {
        setImagePreview(draft.imageUrl)
        setImageUrlInput(draft.imageUrl)
      }
      let host = 'the pasted recipe'
      try {
        host = new URL(data.source?.url || url).hostname.replace(/^www\./, '')
      } catch {
        // pasted text has no link: keep fallback label
      }
      const method =
        data.source?.method === 'ai' ? 'AI extraction' : 'structured recipe data'
      setImportMessage(
        `Filled from ${host} (${method}). Review the fields, then finalize when ready.`,
      )
      setDraftMessage('')
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 501)) {
        setError({
          message:
            'Import from link is ready in the UI, but the API route is not available yet.',
          details: [],
        })
      } else if (err instanceof ApiError) {
        setError(err)
        if (err.status === 401) {
          navigate('/login', {
            replace: true,
            state: { from: '/recipes/new' },
          })
        }
      } else {
        setError({
          message:
            'Could not reach the API. Start the backend on port 3000, then try again.',
          details: [],
        })
      }
    } finally {
      setImporting(false)
    }
  }

  if (authLoading || loadingRecipe) {
    return (
      <section className="page page--narrow">
        <LoadingBlock label={authLoading ? 'Checking login…' : 'Loading recipe…'} />
      </section>
    )
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: isEditMode ? `/recipes/${id}/edit` : '/recipes/new' }}
      />
    )
  }

  if (isEditMode && loadError && !title) {
    return (
      <section className="page page--narrow">
        <h1>Cannot edit recipe</h1>
        <p className="page-lede">{loadError}</p>
        <p>
          <Link to="/">Back to browse</Link>
        </p>
      </section>
    )
  }

  function updateIngredient(index, patch) {
    setIngredients((current) =>
      current.map((ingredient, i) => (i === index ? { ...ingredient, ...patch } : ingredient)),
    )
  }

  function updateStep(index, value) {
    setSteps((current) => current.map((step, i) => (i === index ? value : step)))
  }

  function validate() {
    const next = {}
    if (!title.trim()) next.title = 'Title is required'
    if (title.trim().length > 120) next.title = 'Title must be at most 120 characters'
    if (description.length > 2000) next.description = 'Description must be at most 2000 characters'

    const prep = Number(prepMinutes)
    const cook = Number(cookMinutes)
    if (!Number.isInteger(prep) || prep < 0) next.prepMinutes = 'Prep time must be a whole number ≥ 0'
    if (!Number.isInteger(cook) || cook < 0) next.cookMinutes = 'Cook time must be a whole number ≥ 0'

    const filledIngredients = ingredients.filter(
      (ingredient) => ingredient.name.trim() || ingredient.quantity !== '',
    )
    if (filledIngredients.length === 0) {
      next.ingredients = 'Add at least one ingredient'
    } else {
      filledIngredients.forEach((ingredient, index) => {
        const quantity = Number(ingredient.quantity)
        if (!(quantity > 0)) {
          next[`ingredients.${index}.quantity`] = 'Quantity must be greater than 0'
        }
        if (!ingredient.name.trim()) {
          next[`ingredients.${index}.name`] = 'Ingredient name is required'
        }
      })
    }

    const filledSteps = steps.map((step) => step.trim()).filter(Boolean)
    if (filledSteps.length === 0) next.steps = 'Add at least one step'

    return { next, filledIngredients, filledSteps, prep, cook }
  }

  function buildDraftPayload() {
    return {
      title,
      description,
      prepMinutes,
      cookMinutes,
      ingredients,
      steps,
      image: imagePreview,
      visibility,
    }
  }

  function handleSaveDraft() {
    if (!user) return
    const key =
      activeDraftKey ?? (isEditMode ? draftKeyForEdit(id) : newCreateDraftKey())
    const saved = saveDraft(user.id, key, buildDraftPayload())
    setActiveDraftKey(key)
    if (imagePreview) setRecipeImage(key, imagePreview)
    else clearRecipeImage(key)
    setDraftMessage(
      `Draft saved locally at ${new Date(saved.savedAt).toLocaleString()}. View all under My drafts.`,
    )
    setError(null)
  }

  function handleDiscardDraft() {
    if (!user) return
    if (!activeDraftKey) {
      setDraftMessage('No saved draft for this form yet.')
      return
    }
    clearDraft(user.id, activeDraftKey)
    clearRecipeImage(activeDraftKey)
    if (!isEditMode) setActiveDraftKey(null)
    setImagePreview(null)
    setDraftMessage('Local draft discarded.')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    const { next, filledIngredients, filledSteps, prep, cook } = validate()
    setFieldErrors(next)
    if (Object.keys(next).length > 0) return

    const payload = {
      title: title.trim(),
      description: description.trim(),
      prepMinutes: prep,
      cookMinutes: cook,
      ingredients: filledIngredients.map((ingredient) => ({
        quantity: Number(ingredient.quantity),
        unit: ingredient.unit === '' ? null : ingredient.unit,
        name: ingredient.name.trim(),
      })),
      steps: filledSteps,
      visibility,
    }

    setSubmitting(true)
    try {
      const data = isEditMode
        ? await updateRecipe(id, payload)
        : await publishRecipe(payload)
      if (user && activeDraftKey) {
        clearDraft(user.id, activeDraftKey)
        clearRecipeImage(activeDraftKey)
      }
      // Save the photo on the server if it changed. The recipe is already saved, so a photo
      // failure is reported on the recipe page instead of blocking the save.
      let photoError = null
      if (imagePreview !== savedImage) {
        try {
          if (!imagePreview) await deleteRecipeImage(data.recipe.id)
          else if (imagePreview.startsWith('data:')) {
            await uploadRecipeImage(data.recipe.id, imagePreview)
          } else await linkRecipeImage(data.recipe.id, imagePreview)
        } catch (photoErr) {
          photoError = photoErr.message || 'The upload failed.'
        }
      }
      clearRecipeImage(data.recipe.id)
      setStoredVisibility(data.recipe.id, visibility)
      navigate(`/recipes/${data.recipe.id}`, photoError ? { state: { photoError } } : undefined)
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err)
        if (err.status === 401) {
          navigate('/login', {
            replace: true,
            state: { from: isEditMode ? `/recipes/${id}/edit` : '/recipes/new' },
          })
        }
      } else {
        setError({
          message:
            'Could not reach the API. Start the backend on port 3000, then try again.',
          details: [],
        })
      }
    } finally {
      setSubmitting(false)
    }
  }

  const heading = isEditMode
    ? fromFork
      ? 'Edit your fork'
      : 'Edit recipe'
    : forkDraft
      ? 'Finalize forked recipe'
      : 'Create a recipe'

  const lede = isEditMode
    ? 'Title, description, and times update the recipe record. Ingredient or step changes create a new saved version.'
    : 'Import from a recipe link or fill the form yourself, then finalize as private or public.'

  return (
    <section className="page page--narrow page--editor">
      <header className="page-header">
        <div className="page-header--split">
          <div>
            <h1>{heading}</h1>
            <p className="page-lede">{lede}</p>
            {user && <p className="muted">Signed in as {user.username}</p>}
            <FoodCluster
              kinds={['spoon', 'herb', 'carrot']}
              size={40}
              className="page-header__art"
            />
          </div>
          {!isEditMode && (
            <button
              type="button"
              className="button button--secondary"
              onClick={() => navigate('/drafts')}
            >
              My drafts
            </button>
          )}
        </div>
        <StatusBanner>{forkBanner}</StatusBanner>
        <StatusBanner>{draftMessage}</StatusBanner>
        <StatusBanner>{importMessage}</StatusBanner>
        {loadError && title ? <StatusBanner>{loadError}</StatusBanner> : null}
        <p className="muted">
          Use <strong>Save as draft</strong> anytime. Drafts stay in this browser — open them
          later from My drafts.
        </p>
      </header>

      <FormErrors error={error} fieldErrors={fieldErrors} />

      <form className="form" onSubmit={handleSubmit} noValidate>
        {!isEditMode && (
          <fieldset className="form__fieldset import-strip">
            <legend>Import from a link</legend>
            <p className="muted">
              Paste a recipe URL (or the recipe's text, if the site won't load) to fill this form
              automatically. Review everything before finalizing — nothing is published until you
              choose private or public below.
            </p>
            <div className="import-strip__row">
              <label className="form__field import-strip__field">
                <span className="visually-hidden">Recipe URL</span>
                <input
                  type="text"
                  inputMode="url"
                  name="importUrl"
                  value={importUrl}
                  onChange={(event) => setImportUrl(event.target.value)}
                  placeholder="https://… or paste the recipe text"
                  disabled={importing || submitting}
                  autoComplete="off"
                />
              </label>
              <button
                type="button"
                className="button button--secondary"
                onClick={handleImportFromUrl}
                disabled={importing || submitting}
              >
                {importing ? 'Importing…' : 'Import from link'}
              </button>
            </div>
            {fieldErrors.importUrl && (
              <span className="field-error">{fieldErrors.importUrl}</span>
            )}
          </fieldset>
        )}

        <label className="form__field">
          <span>Title</span>
          <input
            type="text"
            name="title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            required
          />
          {fieldErrors.title && <span className="field-error">{fieldErrors.title}</span>}
        </label>

        <label className="form__field">
          <span>Description</span>
          <textarea
            name="description"
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={2000}
          />
          {fieldErrors.description && (
            <span className="field-error">{fieldErrors.description}</span>
          )}
        </label>

        <fieldset className="form__fieldset">
          <legend>Recipe image</legend>
          <p className="muted">
            Optional. Upload a JPG, PNG, WebP, or GIF (up to 2 MB) or paste an image link.
            Everyone who can see the recipe sees the photo.
          </p>
          {imagePreview ? (
            <img className="recipe-image-preview" src={imagePreview} alt="Recipe preview" />
          ) : null}
          <label className="form__field">
            <span>Upload image</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleImageFileChange}
              disabled={submitting}
            />
          </label>
          <div className="form__row form__row--two">
            <label className="form__field">
              <span>Or image URL</span>
              <input
                type="url"
                value={imageUrlInput}
                onChange={(event) => setImageUrlInput(event.target.value)}
                placeholder="https://…"
                disabled={submitting}
              />
            </label>
            <div className="form__field form__field--actions">
              <span className="form__spacer">Actions</span>
              <div className="action-row action-row--tight">
                <button
                  type="button"
                  className="button button--secondary button--small"
                  onClick={handleApplyImageUrl}
                  disabled={submitting}
                >
                  Use URL
                </button>
                <button
                  type="button"
                  className="button button--secondary button--small"
                  onClick={handleClearImage}
                  disabled={submitting || !imagePreview}
                >
                  Remove image
                </button>
              </div>
            </div>
          </div>
          {fieldErrors.image && <span className="field-error">{fieldErrors.image}</span>}
        </fieldset>

        <div className="form__row form__row--two">
          <label className="form__field">
            <span>Prep time (minutes)</span>
            <input
              type="number"
              name="prepMinutes"
              min="0"
              step="1"
              value={prepMinutes}
              onChange={(event) => setPrepMinutes(event.target.value)}
              required
            />
            {fieldErrors.prepMinutes && (
              <span className="field-error">{fieldErrors.prepMinutes}</span>
            )}
          </label>
          <label className="form__field">
            <span>Cook time (minutes)</span>
            <input
              type="number"
              name="cookMinutes"
              min="0"
              step="1"
              value={cookMinutes}
              onChange={(event) => setCookMinutes(event.target.value)}
              required
            />
            {fieldErrors.cookMinutes && (
              <span className="field-error">{fieldErrors.cookMinutes}</span>
            )}
          </label>
        </div>

        <fieldset className="form__fieldset">
          <legend>Ingredients</legend>
          {fieldErrors.ingredients && (
            <span className="field-error">{fieldErrors.ingredients}</span>
          )}
          {ingredients.map((ingredient, index) => (
            <div key={`ingredient-${index}`} className="repeat-row">
              <div className="form__row">
                <label className="form__field">
                  <span>Quantity</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={ingredient.quantity}
                    onChange={(event) =>
                      updateIngredient(index, { quantity: event.target.value })
                    }
                  />
                </label>
                <label className="form__field">
                  <span>Unit</span>
                  <select
                    value={ingredient.unit}
                    onChange={(event) =>
                      updateIngredient(index, { unit: event.target.value })
                    }
                  >
                    {unitOptions.map((option) => (
                      <option key={option.value || 'none'} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form__field">
                  <span>Name</span>
                  <input
                    type="text"
                    value={ingredient.name}
                    onChange={(event) =>
                      updateIngredient(index, { name: event.target.value })
                    }
                  />
                </label>
              </div>
              {(fieldErrors[`ingredients.${index}.quantity`] ||
                fieldErrors[`ingredients.${index}.name`]) && (
                <span className="field-error">
                  {fieldErrors[`ingredients.${index}.quantity`] ||
                    fieldErrors[`ingredients.${index}.name`]}
                </span>
              )}
              {ingredients.length > 1 && (
                <button
                  type="button"
                  className="button button--secondary button--small"
                  onClick={() =>
                    setIngredients((current) => current.filter((_, i) => i !== index))
                  }
                >
                  Remove ingredient
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setIngredients((current) => [...current, emptyIngredient()])}
          >
            Add ingredient
          </button>
        </fieldset>

        <fieldset className="form__fieldset">
          <legend>Steps (in order)</legend>
          {fieldErrors.steps && <span className="field-error">{fieldErrors.steps}</span>}
          {steps.map((step, index) => (
            <div key={`step-${index}`} className="repeat-row">
              <label className="form__field">
                <span>Step {index + 1}</span>
                <textarea
                  rows={2}
                  value={step}
                  onChange={(event) => updateStep(index, event.target.value)}
                />
              </label>
              {steps.length > 1 && (
                <button
                  type="button"
                  className="button button--secondary button--small"
                  onClick={() => setSteps((current) => current.filter((_, i) => i !== index))}
                >
                  Remove step
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setSteps((current) => [...current, ''])}
          >
            Add step
          </button>
        </fieldset>

        <fieldset className="form__fieldset visibility-picker">
          <legend>Who can see this recipe?</legend>
          <div className="visibility-picker__options" role="radiogroup" aria-label="Recipe visibility">
            <label
              className={`visibility-option${
                visibility === VISIBILITY.PRIVATE ? ' visibility-option--selected' : ''
              }`}
            >
              <input
                type="radio"
                name="visibility"
                value={VISIBILITY.PRIVATE}
                checked={visibility === VISIBILITY.PRIVATE}
                onChange={() => setVisibility(VISIBILITY.PRIVATE)}
                disabled={submitting}
              />
              <span className="visibility-option__title">Private</span>
              <span className="visibility-option__hint">
                Finalized, but only you can see it. It stays out of Browse.
              </span>
            </label>
            <label
              className={`visibility-option${
                visibility === VISIBILITY.PUBLIC ? ' visibility-option--selected' : ''
              }`}
            >
              <input
                type="radio"
                name="visibility"
                value={VISIBILITY.PUBLIC}
                checked={visibility === VISIBILITY.PUBLIC}
                onChange={() => setVisibility(VISIBILITY.PUBLIC)}
                disabled={submitting}
              />
              <span className="visibility-option__title">Public</span>
              <span className="visibility-option__hint">
                Anyone can find it in Browse, view it, and fork it.
              </span>
            </label>
          </div>
        </fieldset>

        <div className="action-row">
          <button type="submit" className="button button--cta" disabled={submitting}>
            {submitting
              ? isEditMode
                ? 'Saving…'
                : 'Finalizing…'
              : isEditMode
                ? 'Save changes'
                : visibility === VISIBILITY.PRIVATE
                  ? 'Finalize as private'
                  : 'Finalize & publish'}
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={handleSaveDraft}
            disabled={submitting}
          >
            Save as draft
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={handleDiscardDraft}
            disabled={submitting}
          >
            Discard draft
          </button>
          <Link
            className="button button--secondary"
            to={isEditMode ? `/recipes/${id}` : '/'}
          >
            Cancel
          </Link>
        </div>
      </form>
    </section>
  )
}

export default RecipeEditorPage
