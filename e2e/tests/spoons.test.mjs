// Spoon measures in the amount sheet: heaped teaspoons are booked in grams, the person can adjust the spoon, a food that is not
// taken by the spoon offers none.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, withPage, apiClient, today, food } from '../lib.mjs';
import { expect } from '../expect.mjs';

let browser; const api = apiClient();
before(async () => {
  browser = await launch();
  await api('PATCH', 'me/settings', { tour_seen: true });
  await api('POST', 'foods', food('Zucker', 400, 0, 100, 0));
  await api('POST', 'foods', food('Apfelkuchen', 250));
});
after(() => browser.close());
const open = async (page, name) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add to Lunch', exact: true }).click();
  await page.getByRole('dialog').getByRole('searchbox').first().fill(name);
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${name}`) }).first().click();
  return page.getByRole('dialog', { name });
};

test('spoons: two heaped teaspoons of sugar, then an own teaspoon weight', async () => {
  await withPage(browser, 'spoons', async (page) => {
    const sheet = await open(page, 'Zucker');
    await sheet.getByRole('button', { name: 'Teaspoon, level' }).click();
    const count = sheet.getByRole('textbox').first();
    await expect(count).toHaveValue('1');
    await sheet.getByRole('button', { name: '2 ×', exact: true }).click();
    await expect(sheet.getByText('= 10 g · ≈ rule of thumb', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Teaspoon, heaped' }).click(); // the count stays, the weight grows
    await expect(count).toHaveValue('2');
    await expect(sheet.getByText('= 16 g · ≈ rule of thumb', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Adjust spoon' }).click();
    await sheet.getByLabel(/^Weight of one piece/).fill('4');
    await sheet.getByRole('button', { name: 'Save piece' }).click();
    await expect(sheet.getByText('= 13 g', { exact: true })).toBeVisible(); // 2 × 6.5
    await sheet.getByRole('button', { name: 'Add to diary' }).click();
    await expect(page.getByRole('button', { name: /^Lunch/ })).toContainText('52');
    const [saved] = await api('GET', 'foods?q=Zucker&limit=1');
    assert.deepEqual(saved.piece, { label: 'Teaspoon', grams: 4 });
    const day = await api('GET', `diary/${today()}`);
    assert.ok(JSON.stringify(day).includes('"amount":13'));
  });
});

test('spoons: none for cake', async () => {
  await withPage(browser, 'spoons-none', async (page) => {
    const sheet = await open(page, 'Apfelkuchen');
    await expect(sheet.getByRole('button', { name: 'Add to diary' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /spoon/i })).toHaveCount(0);
  });
});
