import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, getRecipeLineage, isApiUnavailable } from '../api/client'
import LoadingBlock from '../components/LoadingBlock'
import StatusBanner from '../components/StatusBanner'
import { getRecipeLineage as getMockLineage } from '../data/mockRecipes'

/**
 * The API sends the whole family as `lineage.tree` (nested `children`). Mock data only has
 * the ancestor chain and direct forks, so build the same shape from those.
 */
function treeFromChain(lineage) {
  let node = {
    ...lineage.current,
    children: (lineage.forks ?? []).map((fork) => ({ ...fork, children: [] })),
  }
  const ancestors = lineage.ancestors ?? []
  for (let index = ancestors.length - 1; index >= 0; index -= 1) {
    // An ancestor's `version` is the version its child was forked from.
    const { version, ...ancestor } = ancestors[index]
    node = { ...node, forkedFromVersion: version }
    node = { ...ancestor, children: [node] }
  }
  return { ...node, forkedFromVersion: null }
}

/**
 * One recipe in the tree. Recipes that were deleted, or that are private to someone else,
 * keep their place so the branches stay connected, but show no title and aren't links.
 */
function TreeCard({ node, isCurrent, onPath, currentRef }) {
  const className = [
    'family-tree__node',
    isCurrent && 'family-tree__node--current',
    onPath && !isCurrent && 'family-tree__node--path',
    (node.deleted || node.private) && 'family-tree__node--hidden',
  ]
    .filter(Boolean)
    .join(' ')
  const forkedFrom =
    node.forkedFromVersion != null ? (
      <span className="family-tree__meta">forked from v{node.forkedFromVersion}</span>
    ) : null

  if (node.deleted || node.private) {
    return (
      <span className={className} ref={isCurrent ? currentRef : undefined}>
        <span className="family-tree__title">
          {node.deleted ? '🗑️ Deleted recipe' : '🔒 Private recipe'}
        </span>
        {forkedFrom}
      </span>
    )
  }

  return (
    <Link
      className={className}
      to={`/recipes/${node.id}`}
      ref={isCurrent ? currentRef : undefined}
      aria-current={isCurrent ? 'page' : undefined}
    >
      {isCurrent && <span className="family-tree__eyebrow">You are here</span>}
      {!isCurrent && node.forkedFromVersion == null && (
        <span className="family-tree__eyebrow">Original</span>
      )}
      <span className="family-tree__title">{node.title}</span>
      <span className="family-tree__meta">by {node.author.username}</span>
      {forkedFrom}
    </Link>
  )
}

/** Trunk base, roots, and ground line drawn under the original recipe. */
function Roots() {
  return (
    <svg
      className="family-tree__roots"
      viewBox="0 0 144 44"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M64 0c0 16-6 28-24 36M80 0c0 16 6 28 24 36" strokeWidth="3" />
      <path d="M72 10c0 12-2 20-6 28M54 30c-8 4-16 6-28 8M90 30c8 4 16 6 28 8" strokeWidth="2" opacity="0.6" />
      <path d="M8 40h128" strokeWidth="2" opacity="0.35" />
    </svg>
  )
}

function TreeBranch({ node, currentId, pathIds, currentRef, isRoot = false }) {
  // Each <li> stacks bottom-up (see .family-tree in App.css): roots, then the card, then forks.
  return (
    <li>
      {isRoot && <Roots />}
      <TreeCard
        node={node}
        isCurrent={node.id === currentId}
        onPath={pathIds.has(node.id)}
        currentRef={currentRef}
      />
      {node.children?.length > 0 && (
        <ul>
          {node.children.map((child) => (
            <TreeBranch
              key={child.id}
              node={child}
              currentId={currentId}
              pathIds={pathIds}
              currentRef={currentRef}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

function countNodes(node) {
  return 1 + (node.children ?? []).reduce((sum, child) => sum + countNodes(child), 0)
}

function FamilyTreePage() {
  const { id } = useParams()
  const [lineage, setLineage] = useState(null)
  const [source, setSource] = useState('loading')
  const [message, setMessage] = useState('')
  const [fatal, setFatal] = useState('')
  const currentRef = useRef(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      setSource('loading')
      setMessage('')
      setFatal('')
      try {
        const data = await getRecipeLineage(id)
        if (cancelled) return
        setLineage(data.lineage)
        setSource('api')
      } catch (error) {
        if (cancelled) return
        // Mock data only when the API can't be reached, never for a real answer like 404.
        const mock = isApiUnavailable(error) ? getMockLineage(id) : null
        if (mock) {
          setLineage(mock)
          setSource('mock')
          if (error instanceof ApiError && error.status === 501) {
            setMessage('Lineage API is not implemented yet — showing mock family tree.')
          } else {
            setMessage('Could not reach the API — showing mock family tree.')
          }
        } else {
          setLineage(null)
          setSource('missing')
          setFatal(error instanceof ApiError ? error.message : 'Recipe not found.')
        }
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [id])

  // In a wide tree, scroll sideways so the current recipe is in view.
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [lineage])

  if (source === 'loading') {
    return (
      <section className="page">
        <LoadingBlock label="Loading family tree…" />
      </section>
    )
  }

  if (!lineage) {
    return (
      <section className="page">
        <header className="page-header">
          <h1>Recipe not found</h1>
          <p className="page-lede">{fatal || 'No lineage is available for this recipe.'}</p>
        </header>
        <p>
          <Link className="button button--secondary" to="/">
            Back to browse
          </Link>
        </p>
      </section>
    )
  }

  const ancestors = lineage.ancestors ?? []
  const forks = lineage.forks ?? []
  const current = lineage.current
  const tree = lineage.tree ?? treeFromChain(lineage)
  const pathIds = new Set([...ancestors.map((node) => node.id), current.id])
  const total = countNodes(tree)
  const parent = ancestors.at(-1)

  return (
    <section className="page">
      <header className="page-header">
        <p className="eyebrow">Read-only lineage</p>
        <h1>Family tree</h1>
        <p className="page-lede">
          Every recipe in the {current.title} family. The original is the trunk at the bottom,
          and each fork branches off the recipe it was copied from. The highlighted branch leads
          to this recipe. Select any recipe to open it.
        </p>
        <StatusBanner>{message}</StatusBanner>
        {source === 'api' && <p className="muted">Loaded from the live API.</p>}
      </header>

      <section className="tree-panel">
        <p className="family-tree__summary">
          {total} {total === 1 ? 'recipe' : 'recipes'} in this family ·{' '}
          {ancestors.length === 0
            ? 'this is the original'
            : `${ancestors.length} ${ancestors.length === 1 ? 'generation' : 'generations'} before this one`}{' '}
          · {forks.length} direct {forks.length === 1 ? 'fork' : 'forks'}
        </p>
        <div className="family-tree" role="group" aria-label="Recipe family tree">
          <ul>
            <TreeBranch
              node={tree}
              currentId={current.id}
              pathIds={pathIds}
              currentRef={currentRef}
              isRoot
            />
          </ul>
        </div>
        {lineage.truncated && (
          <p className="muted">This family is very large, so some branches aren't shown.</p>
        )}
      </section>

      <div className="action-row">
        <Link className="button button--secondary" to={`/recipes/${current.id}`}>
          Back to recipe
        </Link>
        {parent && !parent.deleted && (
          <Link className="button button--secondary" to={`/recipes/${current.id}/compare`}>
            Compare with parent
          </Link>
        )}
      </div>
    </section>
  )
}

export default FamilyTreePage
