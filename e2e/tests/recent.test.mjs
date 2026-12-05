// The search in the "Recent" tab: finds a food logged long ago at another meal (beyond the last 20), opens it with the last amount;
// nothing found offers "Search everywhere", which carries the text over to the search tab.
import { test, before, after } from 'node:test';
import { launch, withPage, apiClient, today, shift, food } from '../lib.mjs';
import { expect } from '../expect.mjs';

let browser; const api = apiClient();
before(async () => {
  browser = await launch();
  await api('PATCH', 'me/settings', { tour_seen: true });
  const old = await api('POST', 'foods', food('Müsli Nuss', 380));
  await api('POST', `diary/${shift(today(), -60)}/entries`, { food_id: old.id, meal: 'dinner', amount: 75 });
  for (let i = 0; i < 22; i++) {
    const f = await api('POST', 'foods', food(`Brot ${i}`, 250));
    await api('POST', `diary/${shift(today(), -1)}/entries`, { food_id: f.id, meal: 'breakfast', amount: 50 });
  }
});
after(() => browser.close());

test('recent search: an old food of another meal is found and opens with its last amount', async () => {
  await withPage(browser, 'recent-search', async (page) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Add to Lunch', exact: true }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('tab', { name: 'Recent' }).click();
    await expect(sheet.getByRole('button', { name: /Brot 21/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /Müsli Nuss/ })).toHaveCount(0); // not in the plain list (only the last 20)
    await sheet.getByRole('searchbox', { name: 'Search what you have logged' }).fill('muesli');
    await expect(sheet.getByRole('button', { name: /Müsli Nuss/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /Brot/ })).toHaveCount(0);
    await sheet.getByRole('button', { name: /Müsli Nuss/ }).click();
    await expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue('75');
  });
});

test('recent search: nothing found offers to search everywhere with the same text', async () => {
  await withPage(browser, 'recent-everywhere', async (page) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Add to Lunch', exact: true }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('tab', { name: 'Recent' }).click();
    await sheet.getByRole('searchbox', { name: 'Search what you have logged' }).fill('pizza');
    await expect(sheet.getByText('Nothing you have logged matches “pizza”.')).toBeVisible();
    await sheet.getByRole('button', { name: 'Search everywhere' }).click();
    await expect(sheet.getByRole('tab', { name: 'Search' })).toHaveAttr('aria-selected', 'true');
    await expect(sheet.getByRole('searchbox', { name: 'Name, brand or barcode' })).toHaveValue('pizza');
  });
});
