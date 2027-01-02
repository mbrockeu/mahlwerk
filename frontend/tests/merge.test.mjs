// A template or combo whose foods are in the meal already: lib/merge.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountsDiffer, mergePlan, nameTaken, overlaps, runMerge } from '../src/lib/merge.ts';

const item = (food_id, amount, name = `F${food_id}`, unit = 'g') => ({ food_id, name, brand: null, amount, unit });
const entry = (id, food_id, amount, name) => ({ id, meal: 'breakfast', kcal: 1, ...item(food_id, amount, name) });
const TPL = [item(1, 80), item(2, 12), item(3, 30)]; // toast, butter, sprinkles

test('nothing in common: no question', () => {
  assert.deepEqual(overlaps(TPL, [entry(9, 7, 50)]), []);
  assert.deepEqual(overlaps(TPL, []), []);
});

test('the three answers', () => {
  const there = [entry(10, 1, 40), entry(11, 2, 12), entry(12, 7, 5)];
  assert.deepEqual(overlaps(TPL, there).map((o) => [o.item.food_id, o.amount]), [[1, 80], [2, 12]]);
  assert.deepEqual(mergePlan(TPL, there, 'missing'), { add: [2], set: [], remove: [] });
  assert.deepEqual(mergePlan(TPL, there, 'amounts'), { add: [2], set: [{ entry: there[0], amount: 80 }], remove: [] }); // butter already fits
  assert.deepEqual(mergePlan(TPL, there, 'all'), { add: [0, 1, 2], set: [], remove: [] });
});

test('a food that is there twice ends up once, with the amount of the template', () => {
  const there = [entry(10, 1, 40), entry(11, 1, 80)];
  assert.deepEqual(mergePlan(TPL, there, 'amounts').set, [{ entry: there[0], amount: 80 }]);
  assert.deepEqual(mergePlan(TPL, there, 'amounts').remove, [there[1]]);
  // twice with the right sum: nothing to do
  assert.equal(amountsDiffer(overlaps([item(1, 120)], there)), false);
  assert.deepEqual(mergePlan([item(1, 120)], there, 'amounts'), { add: [], set: [], remove: [] });
  // twice in the template: added up
  assert.equal(overlaps([item(1, 50), item(1, 30)], there)[0].amount, 80);
});

test('a food that is gone is recognised by its name, another unit is another food', () => {
  assert.equal(overlaps([item(null, 10, 'Oats')], [entry(1, 5, 10, 'Oats')]).length, 1);
  assert.equal(overlaps([item(null, 10, 'Oats')], [entry(1, null, 10, 'Rye')]).length, 0);
  assert.equal(overlaps([item(1, 10, 'Milk', 'ml')], [entry(1, 1, 10, 'Milk')]).length, 0);
});

/** A meal in memory; `failOn` lets one kind of call fail. */
function meal(entries, failOn) {
  const state = new Map(entries.map((e) => [e.id, { ...e }]));
  let next = 100;
  const call = (kind, fn) => async (...args) => { if (kind === failOn) throw new Error(kind); return fn(...args); };
  return {
    amounts: () => [...state.values()].map((e) => [e.food_id, e.amount]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    calls: {
      add: call('add', (pos) => pos.map((i) => { const e = entry(next++, TPL[i].food_id, TPL[i].amount); state.set(e.id, e); return { ...e }; })),
      setAmount: call('set', (id, amount) => { state.get(id).amount = amount; }),
      remove: call('remove', (id) => { state.delete(id); }),
      restore: call('restore', (e) => { state.set(next++, { ...e }); }),
    },
  };
}

test('carried out and taken back', async () => {
  const there = [entry(10, 1, 40), entry(11, 1, 20), entry(12, 7, 5)];
  for (const [mode, after] of [
    ['missing', [[1, 20], [1, 40], [2, 12], [3, 30], [7, 5]]],
    ['amounts', [[1, 80], [2, 12], [3, 30], [7, 5]]],
    ['all', [[1, 20], [1, 40], [1, 80], [2, 12], [3, 30], [7, 5]]],
  ]) {
    const m = meal(there);
    const undo = await runMerge(mergePlan(TPL, there, mode), m.calls);
    assert.deepEqual(m.amounts(), after, mode);
    await undo();
    assert.deepEqual(m.amounts(), [[1, 20], [1, 40], [7, 5]], `${mode}, undone`);
  }
});

test('a step that fails leaves the meal as it was', async () => {
  const there = [entry(10, 1, 40)];
  const m = meal(there, 'set');
  await assert.rejects(runMerge(mergePlan(TPL, there, 'amounts'), m.calls), /set/);
  assert.deepEqual(m.amounts(), [[1, 40]]);
});

test('a name that exists', () => {
  const list = [{ id: 1, name: 'Toast mit Streusel' }];
  assert.equal(nameTaken(' toast mit streusel ', list), true);
  assert.equal(nameTaken('Toast mit Streusel', list, 1), false); // itself, while renaming
  assert.equal(nameTaken('Toast', list), false);
  assert.equal(nameTaken('', list), false);
  assert.equal(nameTaken('Toast mit Streusel', null), false);
});
