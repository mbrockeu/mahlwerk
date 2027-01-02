// A template and a combo whose foods are in the meal already: the question, its answers, undo, and the hint on a name that exists.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '../expect.mjs';
import { APP, apiClient, launch, withPage } from '../lib.mjs';

const api = apiClient();
let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

const pad = (n) => String(n).padStart(2, '0');
const dayAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const TODAY = dayAgo(0);
const now = async () => (await api('GET', `diary/${TODAY}`)).meals.breakfast.entries.map((e) => [e.name, e.amount]).sort();
async function waitFor(want) {
  const text = JSON.stringify([...want].sort());
  let got;
  for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    got = JSON.stringify(await now());
    if (got === text) return;
  }
  assert.equal(got, text);
}

async function open(page, tab) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add to Breakfast' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('tab', { name: tab }).click();
  return sheet;
}

test('template and combo into a meal that holds some of their foods', async () => {
  const mk = (name) => api('POST', 'foods', { name, per_100: { kcal: 200, protein: 5, carbs: 20, fat: 5 } });
  const [toast, butter, sprinkles] = [await mk('Smoke Toast'), await mk('Smoke Butter'), await mk('Smoke Sprinkles')];
  const log = (day, f, amount) => api('POST', `diary/${day}/entries`, { food_id: f.id, meal: 'breakfast', amount });
  for (const n of [1, 2, 3]) { await log(dayAgo(n), toast, 70); await log(dayAgo(n), butter, 10); } // three days: a combo
  await api('POST', 'templates', { name: 'Toast party', items: [{ food_id: toast.id, amount: 80 }, { food_id: butter.id, amount: 12 }, { food_id: sprinkles.id, amount: 30 }] });

  await withPage(browser, 'templates-merge', async (page) => {
    // an empty meal: one tap, no question
    let sheet = await open(page, 'Templates');
    await sheet.getByRole('button', { name: /^Toast party/ }).click();
    await waitFor([['Smoke Toast', 80], ['Smoke Butter', 12], ['Smoke Sprinkles', 30]]);
    await page.getByRole('button', { name: 'Undo' }).click();
    await waitFor([]);

    await log(TODAY, toast, 40);
    const START = [['Smoke Toast', 40]];
    for (const [answer, want] of [
      [/^Add only what is missing/, [['Smoke Toast', 40], ['Smoke Butter', 12], ['Smoke Sprinkles', 30]]],
      [/^Take over the amounts/, [['Smoke Toast', 80], ['Smoke Butter', 12], ['Smoke Sprinkles', 30]]],
      [/^Add everything on top/, [['Smoke Toast', 40], ['Smoke Toast', 80], ['Smoke Butter', 12], ['Smoke Sprinkles', 30]]],
    ]) {
      sheet = await open(page, 'Templates');
      await sheet.getByRole('button', { name: /^Toast party/ }).click();
      await expect(sheet.getByText('In the meal: 40 g · would add: 80 g')).toBeVisible();
      assert.deepEqual(await now(), START); // nothing is booked before the answer
      await sheet.getByRole('button', { name: answer }).click();
      await waitFor(want);
      await page.getByRole('button', { name: 'Undo' }).click();
      await waitFor(START);
    }

    // another meal closes the question
    sheet = await open(page, 'Templates');
    await sheet.getByRole('button', { name: /^Toast party/ }).click();
    await expect(sheet.getByTestId('merge-ask')).toBeVisible();
    await sheet.getByRole('button', { name: 'Lunch', exact: true }).click();
    await expect(sheet.getByTestId('merge-ask')).toHaveCount(0);

    // the combo asks the same
    sheet = await open(page, 'Recent');
    await sheet.getByRole('button', { name: /^Smoke Toast · Smoke Butter/ }).click();
    await sheet.getByRole('button', { name: /^Add 2 to the diary/ }).click();
    await sheet.getByRole('button', { name: /^Add only what is missing/ }).click();
    await waitFor([['Smoke Toast', 40], ['Smoke Butter', 10]]);
  });
});

test('a template name that exists gets a hint and can still be saved', async () => {
  await withPage(browser, 'templates-name', async (page) => {
    await page.goto('/');
    const save = page.getByRole('button', { name: 'Save as template' });
    if (!(await save.first().isVisible())) await page.getByRole('button', { name: /^Breakfast/ }).first().click();
    await save.first().click();
    await page.getByLabel('Template name').fill('toast PARTY');
    await expect(page.getByText('You already have a template with this name.', { exact: false })).toBeVisible();
    await page.getByLabel('Template name').fill('Toast party 2');
    await expect(page.getByText('You already have a template with this name.', { exact: false })).toHaveCount(0);
  });
});

test('what is in a template can be changed on the recipes page, without logging anything', async () => {
  const mk = (name, more = {}) => api('POST', 'foods', { name, per_100: { kcal: 100, protein: 5, carbs: 20, fat: 5 }, ...more });
  const [oats, milk] = [await mk('Edit Oats'), await mk('Edit Milk', { unit: 'ml' })];
  const banana = await mk('Edit Banana');
  await api('PUT', `foods/${banana.id}/piece`, { label: 'Piece', grams: 120 });
  await mk('Edit Honey');
  const made = await api('POST', 'templates', { name: 'Porridge', items: [{ food_id: oats.id, amount: 50.123 }, { food_id: milk.id, amount: 200 }, { food_id: oats.id, amount: 30 }] });
  const stored = async () => { const tpl = (await api('GET', 'templates')).find((x) => x.id === made.id); return tpl && [tpl.name, ...tpl.items.map((i) => `${i.name} ${i.amount}`)]; };
  const before = await now();

  await withPage(browser, 'templates-edit', async (page) => {
    await page.goto('/#/recipes');
    await page.getByRole('tab', { name: 'Templates' }).click();
    await page.getByRole('button', { name: /^Porridge/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit template' });
    const picker = (title) => page.getByRole('dialog', { name: title });

    const amount = page.getByRole('dialog', { name: /^Edit (Oats|Milk|Banana|Honey)$/ }); // the amount dialog of the diary, named by the food
    const item = (re) => sheet.getByRole('button', { name: re });

    // cancel changes nothing
    await item(/^Edit Milk, 200 ml/).click();
    assert.equal(await amount.getByRole('button', { name: 'Breakfast' }).count(), 0); // no meal to choose
    await amount.getByLabel('Amount (ml)').fill('1');
    await amount.getByRole('button', { name: 'Take over' }).click();
    await expect(item(/^Edit Milk, 1 ml/)).toBeVisible();
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    assert.deepEqual(await stored(), ['Porridge', 'Edit Oats 50.123', 'Edit Milk 200', 'Edit Oats 30']);

    await page.getByRole('button', { name: /^Porridge/ }).click();
    await item(/^Edit Milk, 200 ml/).click();
    await amount.getByLabel('Amount (ml)').fill('250');
    await amount.getByRole('button', { name: 'Take over' }).click();
    await sheet.getByRole('button', { name: 'Remove Edit Oats' }).nth(1).click();
    // another food: from the amount dialog, as in the diary; it keeps the amount, here counted in pieces
    await item(/^Edit Oats, /).click();
    await amount.getByRole('button', { name: 'Other food' }).click();
    await picker('Swap food').getByRole('searchbox').fill('Edit Banana');
    await picker('Swap food').getByRole('button', { name: /^Edit Banana/ }).click();
    await expect(amount.getByText('Replaces: Edit Oats')).toBeVisible();
    await amount.getByRole('button', { name: 'Piece', exact: true }).click();
    await amount.getByLabel(/^Count/).fill('1.5');
    await amount.getByRole('button', { name: 'Take over' }).click();
    await expect(item(/^Edit Banana, 1.5 × Piece \(180 g\), 180 kcal/)).toBeVisible();
    // closing the amount of a new food leads back to the search
    await sheet.getByRole('button', { name: 'Add food' }).click();
    await picker('Add food').getByRole('searchbox').fill('Edit Honey');
    await picker('Add food').getByRole('button', { name: /^Edit Honey/ }).click();
    await amount.getByRole('button', { name: 'Close' }).click();
    await picker('Add food').getByRole('button', { name: /^Edit Honey/ }).click();
    await amount.getByLabel('Amount (g)').fill('10');
    await amount.getByRole('button', { name: 'Take over' }).click();
    await expect(picker('Add food')).toHaveCount(0);
    await sheet.getByLabel('Template name').fill('Porridge deluxe');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: /^Porridge deluxe/ })).toBeVisible();
    assert.deepEqual(await stored(), ['Porridge deluxe', 'Edit Banana 180', 'Edit Milk 250', 'Edit Honey 10']);

    // the same from the add sheet; an untouched amount stays exactly as it was
    const add = await open(page, 'Templates');
    await add.getByRole('button', { name: 'Options for Porridge deluxe' }).click();
    await add.getByRole('button', { name: 'Edit contents' }).click();
    await sheet.getByRole('button', { name: 'Remove Edit Honey' }).click();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Templates' })).toBeVisible(); // back in the add sheet
    assert.deepEqual(await stored(), ['Porridge deluxe', 'Edit Banana 180', 'Edit Milk 250']);
    assert.deepEqual(await now(), before);

    // view only: the same list to look at, nothing to change (the app's own diary has no such switch)
    if (!APP) {
      await page.evaluate(() => localStorage.setItem('mahlwerk.viewOnly', '1'));
      await page.goto('/?x=1#/recipes?view=templates');
      await page.getByRole('button', { name: /^Porridge deluxe/ }).click();
      const look = page.getByRole('dialog');
      await expect(look.getByText('250 ml')).toBeVisible();
      assert.equal(await look.getByRole('textbox').count(), 0);
      assert.equal(await look.getByRole('button', { name: /Save|Swap|Remove|Delete|Add/ }).count(), 0);
      await page.evaluate(() => localStorage.removeItem('mahlwerk.viewOnly'));
    }

    await page.goto('/?x=2#/recipes?view=templates');
    await page.getByRole('button', { name: /^Porridge deluxe/ }).click();
    await sheet.getByRole('button', { name: 'Delete template' }).click();
    await sheet.getByRole('button', { name: 'Really delete?' }).click();
    await expect(page.getByRole('button', { name: /^Porridge deluxe/ })).toHaveCount(0);
    assert.equal(await stored(), undefined);
  });
});
