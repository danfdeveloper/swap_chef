/**
 * Simple food illustrations used as decorative accents around the app.
 * Variants: tomato, lemon, carrot, spoon, pot, leaf, bowl, herb
 */

const TITLES = {
  tomato: 'Tomato',
  lemon: 'Lemon',
  carrot: 'Carrot',
  spoon: 'Spoon',
  pot: 'Cooking pot',
  leaf: 'Herb leaf',
  bowl: 'Bowl',
  herb: 'Herbs',
}

function FoodArt({ kind = 'leaf', className = '', size = 64, decorative = true }) {
  const title = TITLES[kind] ?? 'Food'
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 64 64',
    className: `food-art food-art--${kind}${className ? ` ${className}` : ''}`,
    role: decorative ? 'presentation' : 'img',
    'aria-hidden': decorative ? true : undefined,
    focusable: 'false',
  }

  return (
    <svg {...common}>
      {!decorative && <title>{title}</title>}
      {kind === 'tomato' && (
        <>
          <circle cx="32" cy="36" r="18" fill="var(--food-red)" />
          <circle cx="26" cy="30" r="4" fill="rgba(255,255,255,0.22)" />
          <path
            d="M24 20c3 1 5 4 8 4s5-3 8-4c-2 5-5 7-8 7s-6-2-8-7z"
            fill="var(--food-leaf)"
          />
          <path d="M32 17v8" stroke="var(--food-stem)" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}
      {kind === 'lemon' && (
        <>
          <ellipse cx="32" cy="34" rx="16" ry="20" fill="var(--food-citrus)" transform="rotate(-18 32 34)" />
          <ellipse cx="28" cy="28" rx="4" ry="6" fill="rgba(255,255,255,0.25)" transform="rotate(-18 28 28)" />
          <path d="M36 14c2 2 3 5 2 7" stroke="var(--food-leaf)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {kind === 'carrot' && (
        <>
          <path d="M28 18c2 12 4 24 6 32 4-2 8-10 10-18-6-2-12-8-16-14z" fill="var(--food-carrot)" />
          <path d="M28 18c4 2 8 4 12 4-2-4-5-8-8-10-2 2-3 4-4 6z" fill="var(--food-leaf)" />
          <path d="M30 12c1 3 2 5 4 6" stroke="var(--food-leaf)" strokeWidth="2" fill="none" />
        </>
      )}
      {kind === 'spoon' && (
        <>
          <ellipse cx="22" cy="20" rx="10" ry="13" fill="var(--food-metal)" transform="rotate(-30 22 20)" />
          <path d="M28 28c8 8 18 20 24 28" stroke="var(--food-metal)" strokeWidth="5" strokeLinecap="round" fill="none" />
          <ellipse cx="20" cy="17" rx="3" ry="5" fill="rgba(255,255,255,0.28)" transform="rotate(-30 20 17)" />
        </>
      )}
      {kind === 'pot' && (
        <>
          <path d="M14 28h36l-3 24H17z" fill="var(--food-pot)" />
          <rect x="12" y="24" width="40" height="6" rx="2" fill="var(--food-pot-dark)" />
          <path d="M10 27h8M46 27h8" stroke="var(--food-pot-dark)" strokeWidth="3" strokeLinecap="round" />
          <path d="M24 18c2-4 4-6 8-6s6 2 8 6" stroke="var(--food-steam)" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.7" />
        </>
      )}
      {kind === 'leaf' && (
        <>
          <path d="M18 46c2-18 14-30 30-34-2 18-12 30-30 34z" fill="var(--food-leaf)" />
          <path d="M20 44c10-8 18-18 24-30" stroke="var(--food-stem)" strokeWidth="1.8" fill="none" />
        </>
      )}
      {kind === 'bowl' && (
        <>
          <ellipse cx="32" cy="28" rx="22" ry="8" fill="var(--food-bowl-rim)" />
          <path d="M12 28c2 16 10 24 20 24s18-8 20-24" fill="var(--food-bowl)" />
          <ellipse cx="32" cy="28" rx="16" ry="4" fill="var(--food-soup)" />
          <circle cx="26" cy="27" r="2" fill="var(--food-citrus)" />
          <circle cx="34" cy="29" r="1.6" fill="var(--food-leaf)" />
        </>
      )}
      {kind === 'herb' && (
        <>
          <path d="M32 50V18" stroke="var(--food-stem)" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M32 28c-8-2-12-8-12-12 8 2 12 6 12 12z" fill="var(--food-leaf)" />
          <path d="M32 34c8-2 12-8 12-12-8 2-12 6-12 12z" fill="var(--food-leaf)" />
          <path d="M32 42c-7-1-11-6-11-10 7 2 11 5 11 10z" fill="var(--food-leaf)" />
        </>
      )}
    </svg>
  )
}

export function FoodDecor({ className = '' }) {
  return (
    <div className={`food-decor${className ? ` ${className}` : ''}`} aria-hidden="true">
      <FoodArt kind="tomato" className="food-decor__item food-decor__item--a" size={58} />
      <FoodArt kind="lemon" className="food-decor__item food-decor__item--b" size={52} />
      <FoodArt kind="carrot" className="food-decor__item food-decor__item--c" size={56} />
      <FoodArt kind="leaf" className="food-decor__item food-decor__item--d" size={48} />
      <FoodArt kind="spoon" className="food-decor__item food-decor__item--e" size={54} />
      <FoodArt kind="herb" className="food-decor__item food-decor__item--f" size={50} />
    </div>
  )
}

export function FoodCluster({ kinds = ['bowl', 'tomato', 'leaf'], size = 44, className = '' }) {
  return (
    <div className={`food-cluster${className ? ` ${className}` : ''}`} aria-hidden="true">
      {kinds.map((kind) => (
        <FoodArt key={kind} kind={kind} size={size} />
      ))}
    </div>
  )
}

export default FoodArt
