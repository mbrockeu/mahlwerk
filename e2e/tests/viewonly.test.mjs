// Looking without logging: the switch of this device (server) and the viewer of the iPad app (app mode: the native side says so).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { APP, launch, withPage, apiClient, today, food } from '../lib.mjs';
import { expect } from '../expect.mjs';

let browser; const api = apiClient();
before(async () => {
  browser = await launch();
  await api('PATCH', 'me/settings', { tour_seen: true });
  await api('PUT', 'me/goal', { kcal: 2000, protein: 100, carbs: 220, fat: 70 });
  const f = await api('POST', 'foods', food('Testbrot', 250));
  await api('POST', `diary/${today()}/entries`, { food_id: f.id, meal: 'breakfast', amount: 100, unit: 'g' });
  await api('PUT', `weights/${today()}`, { kg: 80 });
});
after(() => browser.close());

/** No page offers anything for logging, and what is there stays readable. */
async function onlyLooking(page) {
  await expect(page.getByRole('button', { name: /^Breakfast/ })).toContainText('250');
  await page.getByRole('button', { name: /^Breakfast/ }).click();
  await expect(page.getByText('Testbrot').first()).toBeVisible();
  const gone = async (names) => { for (const name of names) assert.equal(await page.getByRole('button', { name }).count(), 0, String(name)); };
  await gone([/^Add to/, 'Scan barcode', /ml$/, 'Add workout', 'Customise this page', 'Save as template', /yesterday/i]);
  await page.goto('/#/products');
  await expect(page.getByText('Testbrot').first()).toBeVisible();
  await gone(['New product', 'Edit', 'Add to diary']);
  await page.goto('/#/recipes');
  await expect(page.getByRole('heading', { name: 'Recipes', exact: true })).toBeVisible();
  await gone(['New recipe', 'Manage groups']);
  await page.goto('/#/weight');
  await expect(page.getByText('80 kg', { exact: true }).first()).toBeVisible();
  await gone(['Save weight']);
  assert.equal(await page.getByRole('textbox').count(), 0);
  await page.goto('/#/profile/goals'); // a section that is not there: the first one that is
  await expect(page.getByRole('heading', { name: 'Theme' }).or(page.getByText('Theme')).first()).toBeVisible();
  assert.equal(await page.getByRole('link', { name: 'Goals', exact: true }).count(), 0);
}

test('the switch: on, everything for logging is gone; a direct link says why; off again', { skip: APP && 'the app keeps its own diary' }, async () => {
  await withPage(browser, 'viewonly-switch', async (page) => {
    await page.goto('/#/profile/look');
    const toggle = page.getByRole('switch', { name: /Only view on this device/ });
    await toggle.click();
    await expect(page.getByTestId('view-band')).toContainText('View only');
    await page.goto('/#/');
    await onlyLooking(page);
    const before = (await api('GET', `diary/${today()}`)).meals.breakfast.entries.length;
    await page.goto('/?go=add&meal=lunch');
    await expect(page.getByText('This device is set to view only')).toBeVisible();
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal((await api('GET', `diary/${today()}`)).meals.breakfast.entries.length, before);
    await page.getByRole('link', { name: 'Change', exact: true }).click();
    await toggle.click();
    await expect(page.getByTestId('view-band')).toHaveCount(0);
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: 'Add to Breakfast' })).toBeVisible();
  });
});

test('the viewer of the iPad app: states, age of the data, the core refuses writes', { skip: !APP && 'app mode only' }, async () => {
  await withPage(browser, 'viewonly-viewer', async (page) => {
    await page.addInitScript(() => {
      window.mahlwerkDevice = { model: 'iPad', viewer: { state: 'missing', as_of: null, health: null } };
      window.sent = [];
      const native = window.webkit.messageHandlers.mahlwerkNative, post = native.postMessage;
      native.postMessage = (m) => (m.op === 'viewer' ? (window.sent.push(m.action), Promise.resolve({})) : post(m));
    });
    const tell = (viewer) => page.evaluate((v) => window.dispatchEvent(new CustomEvent('mahlwerk-device', { detail: { model: 'iPad', viewer: v } })), viewer);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'No backup from your iPhone yet' })).toBeVisible();
    await page.getByRole('button', { name: 'Search again' }).click();
    await page.getByRole('button', { name: 'Use differently' }).click();
    assert.deepEqual(await page.evaluate(() => window.sent), ['refresh', 'choose']);
    await tell({ state: 'loading', as_of: null, health: null });
    await expect(page.getByRole('heading', { name: 'Fetching your diary' })).toBeVisible();
    await tell({ state: 'ready', as_of: new Date(Date.now() - 5 * 86400000).toISOString(), health: 'off' });
    await expect(page.getByTestId('view-band')).toContainText('a few days old');
    await expect(page.getByText('Nothing came from Apple Health').first()).toBeVisible();
    await tell({ state: 'ready', as_of: new Date().toISOString(), health: 'ok' });
    await expect(page.getByTestId('view-band')).toContainText('As of today');
    await page.getByTestId('view-band').getByRole('button', { name: 'Update' }).click();
    assert.equal(await page.evaluate(() => window.sent.at(-1)), 'refresh');
    assert.equal(await page.evaluate(async (d) => (await window.mahlwerkLocal(`api/v1/water/${d}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"add_ml":250}' })).status, today()), 403);
  });
  await withPage(browser, 'viewonly-viewer-pages', async (page) => {
    await page.addInitScript(() => { window.mahlwerkDevice = { model: 'iPad', viewer: { state: 'ready', as_of: new Date().toISOString(), health: 'ok' } }; });
    await page.goto('/');
    await expect(page.getByText('No value for this day.')).toBeVisible();
    await onlyLooking(page);
    // empty or not: no page asks for logging, and opening one writes nothing by itself (the refusal would show as a toast)
    for (const at of ['', 'history?range=30', 'history?range=30&tab=food', 'history?range=30&tab=body', 'history?range=30&tab=nutrients', 'products', 'recipes', 'weight', 'badges', 'profile/look', 'profile/about']) {
      await page.goto(`/#/${at}`);
      await page.waitForTimeout(700);
      const text = await page.locator('#app').innerText();
      assert.doesNotMatch(text, /tap to (enter|edit)|keep logging|log a meal|add weight|set goal|set a (daily )?goal|your first recipe|only look here/i, at);
    }
  });
});
