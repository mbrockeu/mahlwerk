// Only in app mode (run.sh app): the catalogue file of the device (BLS fixture, SQLite WASM with FTS5) is searched in the page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { APP, launch, withPage, apiClient } from '../lib.mjs';
import { expect } from '../expect.mjs';

let browser; const api = apiClient();
before(async () => { if (!APP) return; browser = await launch(); await api('PATCH', 'me/settings', { tour_seen: true }); });
after(() => browser?.close());

test('app: a basic food from the catalogue on the device, found and added', { skip: !APP && 'app mode only' }, async () => {
  const hits = await api('GET', 'catalog?q=hafer');
  assert.equal(hits[0]?.name, 'Haferflocken');
  const me = await api('GET', 'me');
  assert.deepEqual(me.features, { access_tokens: false, webhooks: false, cookidoo: true, web_recipes: false });
  await withPage(browser, 'app-catalog', async (page) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Add to Breakfast' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('searchbox', { name: 'Name, brand or barcode' }).fill('Haferfl');
    await sheet.getByRole('button', { name: /Oat flakes/ }).click(); // the English name in an English interface
    await expect(page.getByRole('dialog').getByText('Oat flakes', { exact: true })).toBeVisible(); // the amount sheet keeps the English name
    await page.getByRole('button', { name: 'g', exact: true }).click(); // basic foods start with their typical piece (here: a portion)
    await page.getByLabel('Amount (g)').fill('50');
    await page.getByRole('button', { name: 'Add to diary' }).click();
    await expect(page.getByRole('button', { name: /^Breakfast/ })).toContainText('185'); // 50 g * 3.7 kcal
  });
});

test('app: the products page finds a basic food nobody has logged yet, looking at it stores nothing', { skip: !APP && 'app mode only' }, async () => {
  await withPage(browser, 'app-products', async (page) => {
    const stored = (await api('GET', 'foods?limit=500')).length;
    await page.goto('/#/products');
    await page.getByRole('searchbox').fill('apfel');
    await page.getByRole('button', { name: /^Apple/ }).first().click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Add to diary' })).toBeVisible();
    assert.equal((await api('GET', 'foods?limit=500')).length, stored);
    await sheet.getByRole('button', { name: 'Add to diary' }).click();
    await expect(page.getByRole('heading', { name: 'Your products' })).toBeVisible(); // logged: now it is one of the stored ones
    await page.getByRole('searchbox').fill('apple'); // stored under its German name: the English one still finds it
    await expect(page.getByRole('button', { name: /^Apple/ })).toBeVisible();
    await page.getByRole('searchbox').fill('xyzxyz');
    await expect(page.getByText('Nothing found.')).toBeVisible();
  });
});
