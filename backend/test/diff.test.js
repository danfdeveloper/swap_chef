import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffIngredients, diffSteps, normalizeIngredientName, stepSimilarity } from '../src/diff.js';

const ing = (quantity, unit, name) => ({ quantity, unit, name });

test('normalizeIngredientName strips modifiers, notes, and plurals but keeps identity words', () => {
  assert.equal(normalizeIngredientName('Butter, softened'), 'butter');
  assert.equal(normalizeIngredientName('butter, browned'), 'butter');
  assert.equal(normalizeIngredientName('Large Eggs'), 'egg');
  assert.equal(normalizeIngredientName('brown sugar (packed)'), 'brown sugar');
  assert.equal(normalizeIngredientName('finely chopped onions'), 'onion');
  assert.equal(normalizeIngredientName('Fresh Blueberries'), 'blueberry');
  assert.equal(normalizeIngredientName('tomatoes, diced'), 'tomato');
  assert.equal(normalizeIngredientName('peaches'), 'peach');
  assert.equal(normalizeIngredientName('ground beef'), 'ground beef');
  assert.equal(normalizeIngredientName('unsalted butter'), 'unsalted butter');
  assert.equal(normalizeIngredientName('molasses'), 'molasses');
  assert.equal(normalizeIngredientName('chopped'), 'chopped'); // nothing left -> keep name
});

test('ingredients: the API.md example pair', () => {
  const parent = [ing(1, 'cup', 'butter, softened'), ing(0.75, 'cup', 'sugar'), ing(2, null, 'eggs')];
  const fork = [ing(1, 'cup', 'butter, browned'), ing(0.75, 'cup', 'brown sugar'), ing(2, null, 'eggs')];
  assert.deepEqual(diffIngredients(parent, fork), {
    added: [ing(0.75, 'cup', 'brown sugar')],
    removed: [ing(0.75, 'cup', 'sugar')],
    changed: [{ from: ing(1, 'cup', 'butter, softened'), to: ing(1, 'cup', 'butter, browned') }],
  });
});

test('ingredients: quantity and unit changes are "changed"', () => {
  const parent = [ing(2, 'cup', 'flour'), ing(1, 'tsp', 'salt')];
  const fork = [ing(250, 'g', 'flour'), ing(1.5, 'tsp', 'salt')];
  const diff = diffIngredients(parent, fork);
  assert.deepEqual(diff.added, []);
  assert.deepEqual(diff.removed, []);
  assert.deepEqual(diff.changed, [
    { from: ing(2, 'cup', 'flour'), to: ing(250, 'g', 'flour') },
    { from: ing(1, 'tsp', 'salt'), to: ing(1.5, 'tsp', 'salt') },
  ]);
});

test('ingredients: identical lists, reordering, and case/space-only edits report nothing', () => {
  const parent = [ing(1, 'cup', 'Sugar'), ing(2, null, 'eggs')];
  assert.deepEqual(diffIngredients(parent, parent), { added: [], removed: [], changed: [] });
  const fork = [ing(2, null, 'eggs'), ing(1, 'cup', 'sugar  ')];
  assert.deepEqual(diffIngredients(parent, fork), { added: [], removed: [], changed: [] });
});

test('ingredients: ambiguous matches become removal + addition, not a guess', () => {
  // Two leftover parent "butter" lines and one fork "butter" line: can't tell which changed.
  const parent = [ing(1, 'cup', 'butter, softened'), ing(2, 'tbsp', 'butter, melted')];
  const fork = [ing(0.5, 'cup', 'butter')];
  assert.deepEqual(diffIngredients(parent, fork), {
    added: [ing(0.5, 'cup', 'butter')],
    removed: [ing(1, 'cup', 'butter, softened'), ing(2, 'tbsp', 'butter, melted')],
    changed: [],
  });
});

test('ingredients: an unchanged duplicate is matched first, leaving a clear change', () => {
  const parent = [ing(1, 'cup', 'butter, softened'), ing(2, 'tbsp', 'butter, melted')];
  const fork = [ing(1, 'cup', 'butter, softened'), ing(3, 'tbsp', 'butter, melted')];
  assert.deepEqual(diffIngredients(parent, fork), {
    added: [],
    removed: [],
    changed: [{ from: ing(2, 'tbsp', 'butter, melted'), to: ing(3, 'tbsp', 'butter, melted') }],
  });
});

test('ingredients: pure additions and removals, and duplicates count one-to-one', () => {
  const parent = [ing(1, 'cup', 'flour'), ing(1, 'tsp', 'vanilla')];
  const fork = [ing(1, 'cup', 'flour'), ing(1, 'cup', 'flour'), ing(0.5, 'cup', 'walnuts')];
  const diff = diffIngredients(parent, fork);
  assert.deepEqual(diff.removed, [ing(1, 'tsp', 'vanilla')]);
  // second flour line has the same name as an already-matched one; it's an addition
  assert.deepEqual(diff.added, [ing(1, 'cup', 'flour'), ing(0.5, 'cup', 'walnuts')]);
  assert.deepEqual(diff.changed, []);
});

test('steps: the API.md example (insert one step, reword another)', () => {
  const parent = ['Preheat oven to 375°F.', 'Cream butter and sugar.', 'Bake 10 minutes.'];
  const fork = ['Preheat oven to 350°F.', 'Brown the butter and let it cool.', 'Cream butter and sugar.', 'Bake 10 minutes.'];
  assert.deepEqual(diffSteps(parent, fork), {
    added: [{ position: 2, text: 'Brown the butter and let it cool.' }],
    removed: [],
    changed: [{ position: 1, from: 'Preheat oven to 375°F.', to: 'Preheat oven to 350°F.' }],
  });
});

test('steps: removed positions refer to the parent, added/changed to the fork', () => {
  const parent = ['Mix dry ingredients.', 'Sift the flour twice.', 'Add wet ingredients.', 'Bake 10 minutes.'];
  const fork = ['Mix dry ingredients.', 'Add wet ingredients.', 'Bake 12 minutes.', 'Cool on a rack.'];
  assert.deepEqual(diffSteps(parent, fork), {
    added: [{ position: 4, text: 'Cool on a rack.' }],
    removed: [{ position: 2, text: 'Sift the flour twice.' }],
    changed: [{ position: 3, from: 'Bake 10 minutes.', to: 'Bake 12 minutes.' }],
  });
});

test('steps: an unrelated replacement is removal + addition, not "changed"', () => {
  const diff = diffSteps(['Grill over high heat.'], ['Simmer gently in stock for an hour.']);
  assert.deepEqual(diff, {
    added: [{ position: 1, text: 'Simmer gently in stock for an hour.' }],
    removed: [{ position: 1, text: 'Grill over high heat.' }],
    changed: [],
  });
});

test('steps: moving a step shows as one removal and one addition', () => {
  const diff = diffSteps(['A first.', 'B second.', 'C third.'], ['B second.', 'C third.', 'A first.']);
  assert.deepEqual(diff, {
    added: [{ position: 3, text: 'A first.' }],
    removed: [{ position: 1, text: 'A first.' }],
    changed: [],
  });
});

test('steps: identical lists and whitespace-only edits report nothing', () => {
  assert.deepEqual(diffSteps(['Mix.', 'Bake.'], ['Mix.', 'Bake.']), { added: [], removed: [], changed: [] });
  assert.deepEqual(diffSteps(['Mix  well.'], ['Mix well.']), { added: [], removed: [], changed: [] });
});

test('stepSimilarity is word-overlap based', () => {
  assert.equal(stepSimilarity('Bake 10 minutes.', 'Bake 10 minutes.'), 1);
  assert.equal(stepSimilarity('Grill fish.', 'Simmer soup.'), 0);
  assert.ok(stepSimilarity('Preheat oven to 375°F.', 'Preheat oven to 350°F.') >= 0.5);
});
