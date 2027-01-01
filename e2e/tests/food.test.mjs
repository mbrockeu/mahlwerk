import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, withPage, apiClient, food } from '../lib.mjs';
import { expect } from '../expect.mjs';

let browser; const api = apiClient();
before(async () => { browser = await launch(); await api('PATCH', 'me/settings', { tour_seen: true }); });
after(() => browser.close());

test('own food: create with nutrients, set piece and drink flag, find it in search and recent', async () => {
  await withPage(browser, 'food', async (page) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Products' }).click();
    await page.getByRole('button', { name: 'New product' }).click();
    const editor = page.getByRole('dialog');
    await editor.getByLabel('Name', { exact: true }).fill('Smoke Juice');
    await editor.getByRole('combobox', { name: /^Unit/ }).selectOption('ml');
    await editor.getByLabel('Energy (kcal)').fill('45');
    await editor.getByLabel('Protein (g)').fill('0.5');
    await editor.getByLabel('Carbohydrates (g)').fill('10');
    await editor.getByLabel(/^Fat \(/).fill('0.1');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();

    // detail view lists what was entered
    await page.getByRole('button', { name: /Smoke Juice/ }).first().click();
    await expect(page.getByText('45 kcal', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Add to diary' }).click();

    // piece + drink flag are set in the amount sheet
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Set a piece' }).click();
    await sheet.getByLabel('Name', { exact: true }).fill('glass');
    await sheet.getByLabel(/^Weight of one piece/).fill('200');
    await sheet.getByRole('button', { name: 'Save piece' }).click();
    await sheet.getByRole('group', { name: 'Counts as a drink' }).getByRole('button', { name: 'yes' }).click();
    await expect(sheet.getByRole('button', { name: 'yes', exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Add to diary' }).click();

    const [saved] = await api('GET', 'foods?q=Smoke%20Juice&limit=5');
    assert.equal(saved.name, 'Smoke Juice');
    assert.equal(saved.unit, 'ml');
    assert.equal(saved.per_100.kcal, 45);
    assert.equal(saved.piece?.label, 'glass');
    assert.equal(saved.piece?.grams, 200);
    assert.equal(saved.drink, true);

    // shows up in search and in recent of the add sheet
    await page.getByRole('link', { name: 'Today' }).click();
    await page.getByRole('button', { name: 'Add to Lunch' }).click();
    const add = page.getByRole('dialog');
    await add.getByRole('tab', { name: 'Recent' }).click();
    await expect(add.getByRole('button', { name: /Smoke Juice/ })).toBeVisible();
    await add.getByRole('tab', { name: 'Search' }).click();
    await add.getByRole('searchbox', { name: 'Name, brand or barcode' }).fill('smoke jui');
    await expect(add.getByRole('button', { name: /Smoke Juice/ })).toBeVisible();
  });
});

test('amount sheet on a phone with larger text: result and button stay in reach, also above an iOS keyboard', async () => {
  await api('POST', 'foods', food('Smoke Flour', 340));
  await withPage(browser, 'sheet-bar', async (page) => {
    await page.setViewportSize({ width: 302, height: 655 });
    // iOS: the keyboard covers the page, only the visual viewport gets smaller
    await page.addInitScript(() => {
      const vv = new EventTarget(); Object.assign(vv, { scale: 1.3, offsetTop: 0, height: 655, width: 302 }); // as measured in the app: larger text is a scale
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Add to Lunch', exact: true }).click();
    await page.getByRole('dialog').getByRole('searchbox').first().fill('Smoke Flour');
    await page.getByRole('dialog').getByRole('button', { name: /^Smoke Flour/ }).first().click();
    const sheet = page.getByRole('dialog', { name: 'Smoke Flour' });
    const button = sheet.getByRole('button', { name: 'Add to diary' });
    await expect(button).toBeVisible();
    await page.waitForTimeout(500); // the sheet has risen
    const bottom = async () => { const b = await button.boundingBox(); return b.y + b.height; };
    assert.ok(await bottom() <= 655, 'in view without scrolling');
    await sheet.getByRole('textbox').first().focus();
    await page.evaluate(() => { window.visualViewport.height = 397; window.visualViewport.dispatchEvent(new Event('resize')); });
    await page.waitForTimeout(200);
    const b = await bottom();
    assert.ok(b <= 397 && b > 360, `right above the keyboard: ${b}`);
    const field = await sheet.getByRole('textbox').first().boundingBox();
    assert.ok(field.y > 0 && field.y + field.height < 397, 'the field is in view too');
    await page.evaluate(() => { window.visualViewport.height = 655; window.visualViewport.dispatchEvent(new Event('resize')); });
    await page.waitForTimeout(100);
    assert.ok(await bottom() > 600, 'back at the bottom');
    // two fingers zooming in are no keyboard: the visible part gets narrower too
    await page.evaluate(() => { Object.assign(window.visualViewport, { height: 327, width: 151, scale: 2.6 }); window.visualViewport.dispatchEvent(new Event('resize')); });
    await page.waitForTimeout(100);
    assert.ok(await bottom() > 600, 'pinch zoom leaves the sheet alone');
  });
});

test('amount sheet with very large text: the field being typed in is fully in view above the keyboard', async () => {
  await api('POST', 'foods', food('Smoke Sugar', 400));
  await withPage(browser, 'sheet-ax1', async (page) => {
    await page.setViewportSize({ width: 268, height: 583 }); // iPhone at AX1: the page is zoomed by 1.5
    await page.addInitScript(() => {
      const vv = new EventTarget(); Object.assign(vv, { scale: 1.5, offsetTop: 0, height: 583, width: 268 });
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Add to Lunch', exact: true }).click();
    await page.getByRole('dialog').getByRole('searchbox').first().fill('Smoke Sugar');
    await page.getByRole('dialog').getByRole('button', { name: /^Smoke Sugar/ }).first().click();
    const sheet = page.getByRole('dialog', { name: 'Smoke Sugar' });
    const field = sheet.getByRole('textbox').first(), button = sheet.getByRole('button', { name: 'Add to diary' });
    await field.focus();
    const head = sheet.getByRole('button', { name: 'Close' });
    // both ways of iOS: the keys only cover the page, or the page is pushed up under them as well (offsetTop)
    for (const pushed of [false, true]) {
      for (const height of [480, 400, 359]) { // the keys slide in step by step
        await page.evaluate(([h, top]) => { Object.assign(window.visualViewport, { height: h, offsetTop: top }); window.visualViewport.dispatchEvent(new Event('resize')); }, [height, pushed ? 583 - height : 0]);
        await page.waitForTimeout(120);
      }
      await sheet.evaluate((el) => { el.querySelector('.body').scrollTop = 0; }); // as if iOS had scrolled it away
      await field.blur(); await field.focus(); await page.waitForTimeout(600);
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('nav')).visibility), 'hidden');
      const top = pushed ? 224 : 0, f = await field.boundingBox(), b = await button.boundingBox(), h = await head.boundingBox();
      assert.ok(h.y >= top, `pushed ${pushed}: the head is on screen (${h.y})`);
      assert.ok(f.y >= h.y + h.height && f.y + f.height <= b.y, `pushed ${pushed}: field ${f.y}-${f.y + f.height} between ${h.y + h.height} and ${b.y}`);
      assert.ok(b.y + b.height <= top + 359 && b.y + b.height > top + 320, `pushed ${pushed}: the bar right above the keys (${b.y + b.height})`);
    }
  });
});

test('closing a sheet puts the page behind back to where it was', async () => {
  await withPage(browser, 'sheet-settle', async (page) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.addInitScript(() => {
      const vv = new EventTarget(); Object.assign(vv, { scale: 1, offsetTop: 0, height: 700, width: 390 });
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    });
    await page.goto('/');
    const add = page.getByRole('button', { name: 'Add to Lunch', exact: true });
    await add.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    await add.click();
    await page.getByRole('dialog').getByRole('searchbox').first().focus();
    const keys = (height) => page.evaluate((h) => { window.visualViewport.height = h; window.visualViewport.dispatchEvent(new Event('resize')); }, height);
    await keys(380);
    await page.evaluate(() => scrollTo(0, scrollY - 120)); // what iOS does to get at the field
    await keys(700);
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => scrollY), before);
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => scrollY), before);
    assert.equal(await page.evaluate(() => document.body.className.includes('keys')), false);
  });
});
