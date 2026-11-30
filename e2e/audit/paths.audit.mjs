// UI audit, click paths: the everyday tasks on the phone (German, demo data), each done the shortest way the interface offers.
// Every tap, typed field and needed scroll is counted and set against what the user has to decide anyway (`needed`).
// Run: MAHLWERK_DEMO_DATA=1 MW_AUDIT_OUT=/tmp/mw-audit e2e/run.sh ts audit/paths.audit.mjs
import { test, before, after } from 'node:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { BASE, apiClient } from '../lib.mjs';

const OUT = process.env.MW_AUDIT_OUT ?? '/tmp/mw-audit';
mkdirSync(`${OUT}/paths`, { recursive: true });
const src = readFileSync(new URL('../../frontend/src/lib/i18n.ts', import.meta.url), 'utf8');
const de = Object.fromEntries([...src.slice(src.indexOf('\nconst de')).matchAll(/(\w+): '((?:[^'\\]|\\.)*)'/g)].map((m) => [m[1], m[2]]));
const t = (key, args = {}) => de[key].replace(/\{(\w+)\}/g, (_, k) => args[k] ?? '');

/** Counts what the user does: taps, typing, scrolling to reach the next control (the control was not on screen). */
function recorder(page, flow) {
  const steps = [];
  // reachable without scrolling: inside the viewport AND really hit at its centre (not under the fixed bottom bar)
  const onScreen = async (loc) => {
    const box = await loc.boundingBox();
    const vp = page.viewportSize();
    if (!box || box.y < 0 || box.y + box.height > vp.height) return false;
    return loc.evaluate((el, [x, y]) => { const top = document.elementFromPoint(x, y); return !!top && (el === top || el.contains(top)); }, [box.x + box.width / 2, box.y + box.height / 2]);
  };
  const note = async (kind, loc, what) => {
    await loc.waitFor({ state: 'visible' });
    if (!(await onScreen(loc))) { steps.push({ kind: 'scroll', what: `zu „${what}“` }); await loc.scrollIntoViewIfNeeded(); }
  };
  return {
    steps,
    tap: async (loc, what) => { await note('tap', loc, what); steps.push({ kind: 'tap', what }); await loc.click(); await page.waitForTimeout(250); },
    type: async (loc, value, what) => { await note('type', loc, what); steps.push({ kind: 'type', what: `${what}: ${value}` }); await loc.fill(value); await page.waitForTimeout(250); },
    shot: (i) => page.screenshot({ path: `${OUT}/paths/${flow}-${i}.png` }),
  };
}

const dialog = (p) => p.getByRole('dialog').last();
const btn = (scope, name) => scope.getByRole('button', { name, exact: true }).first();
const amountField = (p) => dialog(p).locator('input[inputmode="decimal"], input[type="number"], input[inputmode="numeric"]').first();
async function pickGrams(r, p) { // basic foods start with a typical piece: switch to grams when that is offered
  const g = dialog(p).getByRole('button', { name: 'g', exact: true });
  if (await g.count() && (await g.getAttribute('aria-pressed')) !== 'true') await r.tap(g, 'Einheit g');
}

const FLOWS = [
  { name: 'suchen-und-eintragen', title: 'Lebensmittel suchen und mit Menge eintragen (Frühstück, Joghurt, 150 g)', needed: 5,
    why: 'Mahlzeit, Suchbegriff, Treffer, Menge, Bestätigen',
    run: async (r, p) => {
      await r.tap(btn(p, t('addTo', { meal: t('breakfast') })), '+ Frühstück');
      await r.type(dialog(p).getByRole('searchbox'), 'Joghurt', 'Suche');
      await r.tap(dialog(p).locator('button').filter({ hasText: /kcal/ }).first(), 'erster Treffer');
      await pickGrams(r, p);
      await r.type(amountField(p), '150', 'Menge');
      await r.tap(btn(dialog(p), t('saveToDiary')), 'Eintragen');
    } },
  { name: 'suchen-ueber-scanknopf', title: 'Wie oben, aber über den Scan-Knopf unten (Mahlzeit nach Uhrzeit)', needed: 4,
    why: 'Suchbegriff, Treffer, Menge, Bestätigen (Mahlzeit passt zur Uhrzeit)',
    run: async (r, p) => {
      await r.tap(p.getByRole('button', { name: t('navScan') }).first(), 'Scan-Knopf');
      await r.tap(dialog(p).getByRole('tab', { name: t('tabSearch') }), 'Reiter Suchen');
      await r.type(dialog(p).getByRole('searchbox'), 'Joghurt', 'Suche');
      await r.tap(dialog(p).locator('button').filter({ hasText: /kcal/ }).first(), 'erster Treffer');
      await pickGrams(r, p);
      await r.type(amountField(p), '150', 'Menge');
      await r.tap(btn(dialog(p), t('saveToDiary')), 'Eintragen');
    } },
  { name: 'zuletzt-ueber-scanknopf', title: 'Zuletzt Gegessenes über den Scan-Knopf unten', needed: 2, why: 'Lebensmittel, Bestätigen (Mahlzeit nach Uhrzeit)',
    run: async (r, p) => {
      await r.tap(p.getByRole('button', { name: t('navScan') }).first(), 'Scan-Knopf');
      await r.tap(dialog(p).getByRole('tab', { name: t('tabRecent') }), 'Reiter Zuletzt');
      await r.tap(dialog(p).locator('button').filter({ hasText: /zuletzt [0-9]/ }).first(), 'Lebensmittel');
      await r.tap(btn(dialog(p), t('saveToDiary')), 'Eintragen');
    } },
  { name: 'zuletzt-eintragen', title: 'Zuletzt gegessenes Lebensmittel noch einmal eintragen (Mittagessen)', needed: 3,
    why: 'Mahlzeit, Lebensmittel, Bestätigen (Menge wie zuletzt)',
    run: async (r, p) => {
      await r.tap(btn(p, t('addTo', { meal: t('lunch') })), '+ Mittagessen');
      await r.tap(dialog(p).getByRole('tab', { name: t('tabRecent') }), 'Reiter Zuletzt');
      await r.tap(dialog(p).locator('button').filter({ hasText: /zuletzt [0-9]/ }).first(), 'Lebensmittel');
      await r.tap(btn(dialog(p), t('saveToDiary')), 'Eintragen');
    } },
  { name: 'wie-gestern', title: 'Abendessen wie gestern übernehmen', needed: 1, why: 'eine Entscheidung',
    run: async (r, p) => { await r.tap(p.getByRole('button', { name: new RegExp(`^${t('sameAsYesterday')}`) }).first(), 'Wie gestern'); } },
  { name: 'wasser', title: 'Ein Glas Wasser (250 ml) eintragen', needed: 1, why: 'eine Entscheidung',
    run: async (r, p) => { await r.tap(p.getByRole('button', { name: t('waterAddAria', { n: '250' }) }).first(), '+250 ml'); } },
  { name: 'gewicht', title: 'Gewicht von heute eintragen (ab Tagesansicht)', needed: 2, why: 'Wert, Bestätigen',
    run: async (r, p) => {
      await r.tap(p.locator('a.wt').first(), 'Gewichtskachel');
      await r.type(p.getByRole('textbox').first(), '81,2', 'Gewicht');
      await r.tap(btn(p, t('weightSave')), 'Speichern');
    } },
  { name: 'menge-aendern', title: 'Menge eines Frühstückseintrags ändern', needed: 3, why: 'Eintrag, neue Menge, Bestätigen',
    run: async (r, p) => {
      await r.tap(p.getByRole('button', { name: new RegExp(`^${t('breakfast')}`) }).first(), 'Frühstück aufklappen');
      await r.tap(p.getByRole('button', { name: /g, \d+ kcal|kcal/ }).filter({ hasNot: p.locator('.plus') }).nth(0), 'Eintrag');
      await pickGrams(r, p);
      await r.type(amountField(p), '80', 'Menge');
      await r.tap(btn(dialog(p), t('saveChange')), 'Änderung speichern');
    } },
  { name: 'eintrag-loeschen', title: 'Einen Frühstückseintrag löschen', needed: 2, why: 'Eintrag, Löschen',
    run: async (r, p) => {
      await r.tap(p.getByRole('button', { name: new RegExp(`^${t('breakfast')}`) }).first(), 'Frühstück aufklappen');
      await r.tap(p.getByRole('button', { name: /kcal/ }).filter({ hasNot: p.locator('.plus') }).nth(0), 'Eintrag');
      await r.tap(dialog(p).getByRole('button', { name: t('deleteEntry') }), 'Eintrag löschen');
      const confirm = p.getByRole('button', { name: /^(Löschen|Ja, löschen|Wirklich löschen\?)$/ });
      if (await confirm.count()) await r.tap(confirm.first(), 'Bestätigen');
    } },
  { name: 'gestern-nachtragen', title: 'Für gestern ein zuletzt gegessenes Lebensmittel nachtragen', needed: 4, why: 'Tag, Mahlzeit, Lebensmittel, Bestätigen',
    run: async (r, p) => {
      await r.tap(p.getByRole('button', { name: t('prevDay') }), 'Vortag');
      await r.tap(btn(p, t('addTo', { meal: t('snack') })), '+ Snacks');
      await r.tap(dialog(p).getByRole('tab', { name: t('tabRecent') }), 'Reiter Zuletzt');
      await r.tap(dialog(p).locator('button').filter({ hasText: /zuletzt [0-9]/ }).first(), 'Lebensmittel');
      await r.tap(btn(dialog(p), t('saveToDiary')), 'Eintragen');
    } },
  { name: 'training', title: 'Training hinzufügen (erste Sportart, 30 Minuten)', needed: 3, why: 'Sportart, Dauer, Bestätigen',
    run: async (r, p) => {
      await r.tap(btn(p, t('actAddWorkout')), 'Training hinzufügen');
      const d = dialog(p);
      await r.tap(d.locator('button.chip, [role="radio"], button[aria-pressed]').first(), 'Sportart');
      await r.type(d.locator('input').filter({ hasNot: p.locator('[type=hidden]') }).first(), '30', 'Dauer');
      await r.tap(d.getByRole('button', { name: new RegExp(`^(${t('save')}|Hinzufügen|Eintragen)`) }).last(), 'Speichern');
    } },
  { name: 'tagesziel-wegtippen', title: 'Tagesziel ändern, Tastatur durch Wegtippen schließen: erscheint Speichern?', needed: 3, why: 'Ort finden, Wert, Bestätigen',
    run: async (r, p) => {
      await r.tap(p.getByRole('button', { name: t('menuOpen'), exact: true }).first(), 'Menü (Avatar)');
      await r.tap(p.getByRole('menuitem', { name: new RegExp(t('navProfile')) }).first(), 'Ziele & Profil');
      await r.tap(p.getByRole('link', { name: new RegExp(`^${t('gpGroupGoals')}`) }).or(p.getByRole('button', { name: new RegExp(`^${t('gpGroupGoals')}`) })).first(), 'Ziele');
      await r.type(p.getByRole('textbox', { name: /kcal/i }).or(p.getByRole('spinbutton', { name: /kcal/i })).first(), '2300', 'kcal');
      await r.tap(p.getByRole('heading', { level: 1 }).first(), 'woanders hintippen (Tastatur zu)');
      await r.tap(p.getByRole('button', { name: new RegExp(`^${t('save')}`) }).first(), 'Speichern');
    } },
  { name: 'tagesziel', title: 'Tagesziel (kcal) ändern', needed: 3, why: 'Ort finden, Wert, Bestätigen',
    run: async (r, p) => {
      await r.tap(p.getByRole('button', { name: t('menuOpen'), exact: true }).first(), 'Menü (Avatar)');
      await r.tap(p.getByRole('menuitem', { name: new RegExp(t('navProfile')) }).first(), 'Ziele & Profil');
      await r.tap(p.getByRole('link', { name: new RegExp(`^${t('gpGroupGoals')}`) }).or(p.getByRole('button', { name: new RegExp(`^${t('gpGroupGoals')}`) })).first(), 'Ziele');
      await r.type(p.getByRole('textbox', { name: /kcal/i }).or(p.getByRole('spinbutton', { name: /kcal/i })).first(), '2200', 'kcal');
      r.steps.push({ kind: 'tap', what: 'Eingabe bestätigen (Fertig/Enter)' }); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
      await r.tap(p.getByRole('button', { name: new RegExp(`^${t('save')}`) }).first(), 'Speichern');
    } },
];

let browser; const api = apiClient();
before(async () => {
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--disable-gpu', '--no-sandbox'], headless: true });
  await api('PATCH', 'me/settings', { tour_seen: true });
  await api('POST', 'me/demo-data', { days: 45 });
});
after(() => browser?.close());

test('UI audit: click paths of the everyday tasks', { timeout: 15 * 60_000 }, async () => {
  const results = [];
  const context = await browser.newContext({ baseURL: BASE, locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  for (const f of FLOWS) {
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    await page.addLocatorHandler(page.getByRole('button', { name: /^(Weiter)$/ }), (b) => b.click());
    const r = recorder(page, f.name);
    let error = null;
    try {
      await page.goto('/#/'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);
      if (process.env.MW_PATHS_CLOSE_WEEK) { const x = page.locator('section').filter({ hasText: /Wochenbilanz/i }).getByRole('button').first(); if (await x.isVisible().catch(() => false)) await x.click(); await page.waitForTimeout(800); }
      await f.run(r, page);
      await page.waitForTimeout(400);
    } catch (e) { error = e.message.split('\n')[0]; }
    await r.shot('ende').catch(() => {});
    const taps = r.steps.filter((s) => s.kind === 'tap').length, types = r.steps.filter((s) => s.kind === 'type').length, scrolls = r.steps.filter((s) => s.kind === 'scroll').length;
    results.push({ name: f.name, title: f.title, needed: f.needed, why: f.why, taps, types, scrolls, total: taps + types + scrolls, steps: r.steps, error });
    console.log(`# ${f.name}: ${taps} taps, ${types} typed, ${scrolls} scrolls (needed ${f.needed})${error ? ` ERROR ${error}` : ''}`);
    await page.close();
  }
  await context.close();
  writeFileSync(`${OUT}/${process.env.MW_PATHS_CLOSE_WEEK ? 'paths-ohne-wochenbilanz' : 'paths'}.json`, JSON.stringify(results, null, 1));
});
