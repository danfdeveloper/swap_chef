/**
 * Recipe diff engine (FR-05). Pure functions with no store access, so they can be tested
 * against known before/after pairs. The route in routes/recipes.js loads the data.
 *
 * Output shapes follow docs/API.md ("Diff").
 *
 * Ingredient rules:
 *   1. Ingredients that are identical (same quantity, unit, and name ignoring case and
 *      extra spaces) are unchanged and left out of the report.
 *   2. The rest are matched by normalized name (see normalizeIngredientName). A pair is
 *      reported as "changed" only when exactly one leftover parent ingredient and exactly
 *      one leftover fork ingredient share that name.
 *   3. Anything else, including ambiguous matches, is reported as a removal plus an
 *      addition rather than a guessed substitution.
 *
 * Step rules:
 *   1. Steps whose text is identical (ignoring extra spaces) are aligned in order using a
 *      longest-common-subsequence match. Those steps are unchanged.
 *   2. Between two aligned steps, leftover parent and fork steps are paired in order when
 *      their wording is similar enough (see STEP_SIMILARITY). Those are "changed".
 *   3. Leftover fork steps are "added" (fork positions); leftover parent steps are
 *      "removed" (parent positions). Positions are 1-based.
 */

// Words that describe preparation, size, or state rather than which ingredient it is.
// Kept short on purpose: words that change the ingredient itself ("brown" sugar, "ground"
// beef, "unsalted" butter) are not stripped.
const MODIFIERS = new Set([
  'fresh', 'freshly', 'large', 'medium', 'small',
  'chopped', 'diced', 'minced', 'sliced', 'grated', 'shredded', 'crushed', 'cubed',
  'peeled', 'halved', 'quartered', 'sifted', 'packed', 'beaten', 'whisked',
  'softened', 'melted', 'cold', 'warm', 'chilled', 'room', 'temperature',
  'finely', 'roughly', 'coarsely', 'thinly', 'lightly',
  'optional', 'divided',
]);

// Two steps count as the same step reworded when their word overlap (Dice coefficient)
// is at least this high. Below it they are reported as a removal plus an addition.
export const STEP_SIMILARITY = 0.5;

const collapse = (text) => String(text).trim().replace(/\s+/g, ' ');
const words = (text) => collapse(text).toLowerCase().match(/[a-z0-9]+/g) ?? [];

// Words that look plural but aren't.
const NOT_PLURAL = new Set(['molasses', 'swiss', 'grits', 'series']);

function singular(word) {
  if (word.length <= 3 || NOT_PLURAL.has(word) || word.endsWith('us')) return word; // hummus, asparagus
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`; // berries -> berry
  if (word.endsWith('oes')) return word.slice(0, -2); // tomatoes -> tomato
  if (/(ches|shes|xes)$/.test(word)) return word.slice(0, -2); // peaches -> peach
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1); // eggs -> egg
  return word;
}

/**
 * Normalized ingredient name used for matching. Drops anything after the first comma
 * ("butter, softened") and in parentheses, strips modifier words, and makes the last word
 * singular. Falls back to the lowercased name if nothing is left.
 *
 *   "Butter, softened"        -> "butter"
 *   "Large Eggs"              -> "egg"
 *   "brown sugar (packed)"    -> "brown sugar"
 */
export function normalizeIngredientName(name) {
  const base = collapse(name).toLowerCase().replace(/\([^)]*\)/g, ' ').split(',')[0];
  const kept = words(base).filter((w) => !MODIFIERS.has(w));
  if (kept.length === 0) return collapse(name).toLowerCase();
  kept[kept.length - 1] = singular(kept[kept.length - 1]);
  return kept.join(' ');
}

const sameIngredient = (a, b) =>
  a.quantity === b.quantity &&
  (a.unit ?? null) === (b.unit ?? null) &&
  collapse(a.name).toLowerCase() === collapse(b.name).toLowerCase();

const copyIngredient = ({ quantity, unit, name }) => ({ quantity, unit: unit ?? null, name });

/** @returns {{ added: object[], removed: object[], changed: {from: object, to: object}[] }} */
export function diffIngredients(parent, fork) {
  // 1. Identical ingredients are unchanged (matched one-to-one, so duplicates count).
  const parentLeft = parent.map((item, index) => ({ item, index }));
  const forkLeft = [];
  for (const [index, item] of fork.entries()) {
    const match = parentLeft.findIndex((p) => sameIngredient(p.item, item));
    if (match === -1) forkLeft.push({ item, index });
    else parentLeft.splice(match, 1);
  }

  // 2. Pair leftovers by normalized name, only when the match is unambiguous.
  const byName = (list) => {
    const groups = new Map();
    for (const entry of list) {
      const key = normalizeIngredientName(entry.item.name);
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    return groups;
  };
  const parentGroups = byName(parentLeft);
  const forkGroups = byName(forkLeft);
  const pairedParent = new Set();
  const changedByForkIndex = new Map();
  for (const [key, forkEntries] of forkGroups) {
    const parentEntries = parentGroups.get(key) ?? [];
    if (forkEntries.length === 1 && parentEntries.length === 1) {
      pairedParent.add(parentEntries[0].index);
      changedByForkIndex.set(forkEntries[0].index, parentEntries[0].item);
    }
  }

  // 3. Everything else is an addition or a removal. Fork order for added/changed,
  //    parent order for removed.
  const added = [];
  const changed = [];
  for (const { item, index } of forkLeft) {
    const from = changedByForkIndex.get(index);
    if (from) changed.push({ from: copyIngredient(from), to: copyIngredient(item) });
    else added.push(copyIngredient(item));
  }
  const removed = parentLeft.filter((p) => !pairedParent.has(p.index)).map((p) => copyIngredient(p.item));

  return { added, removed, changed };
}

/** Word-overlap similarity between two steps, from 0 (nothing shared) to 1. */
export function stepSimilarity(a, b) {
  const left = new Set(words(a));
  const right = new Set(words(b));
  if (left.size === 0 && right.size === 0) return 1;
  let shared = 0;
  for (const w of left) if (right.has(w)) shared += 1;
  return (2 * shared) / (left.size + right.size);
}

/**
 * Longest common subsequence of a and b under `same`. Returns matched index pairs
 * [[i, j], ...] in increasing order.
 */
function lcsPairs(a, b, same) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = same(a[i], b[j])
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(a[i], b[j]) && table[i][j] === table[i + 1][j + 1] + 1) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

/** @returns {{ added: object[], removed: object[], changed: object[] }} */
export function diffSteps(parent, fork) {
  const added = [];
  const removed = [];
  const changed = [];

  // Handle the run of unmatched steps between two identical anchors.
  const handleGap = (pStart, pEnd, fStart, fEnd) => {
    const gapParent = parent.slice(pStart, pEnd);
    const gapFork = fork.slice(fStart, fEnd);
    const similar = lcsPairs(gapParent, gapFork, (x, y) => stepSimilarity(x, y) >= STEP_SIMILARITY);
    const pairedParent = new Set(similar.map(([i]) => i));
    const pairedFork = new Map(similar.map(([i, j]) => [j, i]));
    gapFork.forEach((text, j) => {
      const position = fStart + j + 1;
      if (pairedFork.has(j)) changed.push({ position, from: gapParent[pairedFork.get(j)], to: text });
      else added.push({ position, text });
    });
    gapParent.forEach((text, i) => {
      if (!pairedParent.has(i)) removed.push({ position: pStart + i + 1, text });
    });
  };

  const anchors = lcsPairs(parent, fork, (x, y) => collapse(x) === collapse(y));
  let p = 0;
  let f = 0;
  for (const [i, j] of [...anchors, [parent.length, fork.length]]) {
    handleGap(p, i, f, j);
    p = i + 1;
    f = j + 1;
  }

  const byPosition = (x, y) => x.position - y.position;
  return { added: added.sort(byPosition), removed: removed.sort(byPosition), changed: changed.sort(byPosition) };
}

const FIELDS = ['title', 'description', 'prepMinutes', 'cookMinutes'];

/**
 * Full diff between a parent recipe at a version and a fork at a version.
 * `parent` / `fork` are { recipe, version } where recipe is a store Recipe and version a
 * store Version.
 */
export function diffRecipes(parent, fork) {
  return {
    from: { recipeId: parent.recipe.id, version: parent.version.version, title: parent.recipe.title },
    to: { recipeId: fork.recipe.id, version: fork.version.version, title: fork.recipe.title },
    fields: FIELDS.filter((field) => parent.recipe[field] !== fork.recipe[field]).map((field) => ({
      field,
      from: parent.recipe[field],
      to: fork.recipe[field],
    })),
    ingredients: diffIngredients(parent.version.ingredients, fork.version.ingredients),
    steps: diffSteps(parent.version.steps, fork.version.steps),
  };
}
