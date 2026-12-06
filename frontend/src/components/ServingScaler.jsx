function ServingScaler({
  baseServings,
  desiredServings,
  onBaseChange,
  onDesiredChange,
  scale,
}) {
  function setQuickMultiplier(multiplier) {
    const base = Number(baseServings) > 0 ? Number(baseServings) : 4
    onDesiredChange(String(Math.round(base * multiplier * 100) / 100))
  }

  return (
    <div className="serving-scaler">
      <div className="serving-scaler__row">
        <label className="form__field serving-scaler__field">
          <span>As written (servings)</span>
          <input
            type="number"
            min="1"
            step="1"
            value={baseServings}
            onChange={(event) => onBaseChange(event.target.value)}
          />
        </label>
        <label className="form__field serving-scaler__field">
          <span>Make this many</span>
          <input
            type="number"
            min="1"
            step="1"
            value={desiredServings}
            onChange={(event) => onDesiredChange(event.target.value)}
          />
        </label>
      </div>
      <div className="serving-scaler__quick">
        <span className="muted">Quick multiply:</span>
        {[
          { label: '½×', value: 0.5 },
          { label: '1×', value: 1 },
          { label: '2×', value: 2 },
          { label: '3×', value: 3 },
        ].map((option) => {
          const active = Math.abs(scale - option.value) < 0.001
          return (
            <button
              key={option.value}
              type="button"
              className={`button button--secondary button--small${active ? ' is-pressed' : ''}`}
              aria-pressed={active}
              onClick={() => setQuickMultiplier(option.value)}
            >
              {option.label}
            </button>
          )
        })}
      </div>
      <p className="muted serving-scaler__note">
        Ingredients scaled by {formatScale(scale)}×
        {scale === 1 ? ' (as written)' : ''}. Does not change the saved recipe.
      </p>
    </div>
  )
}

export function formatScale(scale) {
  if (!Number.isFinite(scale)) return '1'
  return String(Math.round(scale * 100) / 100)
}

export function formatScaledQuantity(quantity, scale) {
  const value = Number(quantity) * scale
  if (!Number.isFinite(value)) return String(quantity ?? '')
  return String(Math.round(value * 100) / 100)
}

export function computeServingScale(baseServings, desiredServings) {
  const base = Number(baseServings)
  const desired = Number(desiredServings)
  if (!(base > 0) || !(desired > 0)) return 1
  return desired / base
}

export default ServingScaler
