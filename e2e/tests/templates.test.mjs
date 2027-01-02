// A template and a combo whose foods are in the meal already: the question, its answers, undo, and the hint on a name that exists.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '../expect.mjs';
import { apiClient, launch, withPage } from '../lib.mjs';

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
