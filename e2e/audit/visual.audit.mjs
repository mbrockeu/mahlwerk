// UI audit, not a pass/fail test: visit every view and the main sheets in 8 variants (phone / desktop, de / en, light / dark),
// keep a screenshot of each and run layout checks in the page plus axe-core. Findings go to $MW_AUDIT_OUT/findings.json.
// Run: MAHLWERK_DEMO_DATA=1 MW_AUDIT_OUT=/tmp/mw-audit e2e/run.sh ts audit/visual.audit.mjs (web build only; the app build is not wired up)
// MW_AUDIT_VARIANTS=phone-de-light,... limits the variants, MW_AUDIT_DSF=2 sharper phone shots, MW_AUDIT_WIDTH / _HEIGHT another phone size (iOS large text zooms the page: 393 px / 1.3 = 302), MW_AUDIT_FRESH=1 a first start (no demo data, tour not seen).
import { test, before, after } from 'node:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { readFileSync as rf } from 'node:fs';
import { BASE, APP, apiClient } from '../lib.mjs';

const OUT = process.env.MW_AUDIT_OUT ?? '/tmp/mw-audit';
mkdirSync(`${OUT}/shots`, { recursive: true });
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

// the interface texts, read from the source (key: 'text' pairs of the en and de dictionaries)
const src = readFileSync(new URL('../../frontend/src/lib/i18n.ts', import.meta.url), 'utf8');
const cut = src.indexOf('\nconst de');
const dictOf = (s) => Object.fromEntries([...s.matchAll(/(\w+): '((?:[^'\\]|\\.)*)'/g)].map((m) => [m[1], m[2].replace(/\\'/g, "'")]));
const T = { en: dictOf(src.slice(0, cut)), de: dictOf(src.slice(cut)) };
const t = (lang, key, args = {}) => (T[lang][key] ?? T.en[key]).replace(/\{(\w+)\}/g, (_, k) => args[k] ?? '');

const VARIANTS = [];
for (const device of ['phone', 'desktop']) for (const lang of ['de', 'en']) for (const scheme of ['light', 'dark']) VARIANTS.push({ device, lang, scheme });
const DEVICES = {
  phone: { viewport: { width: Number(process.env.MW_AUDIT_WIDTH ?? 390), height: Number(process.env.MW_AUDIT_HEIGHT ?? 844) }, isMobile: true, hasTouch: true, deviceScaleFactor: Number(process.env.MW_AUDIT_DSF ?? 1) },
  desktop: { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 },
};

const dialog = (page) => page.getByRole('dialog').last();
const btn = (scope, name) => scope.getByRole('button', { name, exact: true }).first();
/** Screens: a hash route, optionally a step that opens a sheet. `full`: a full-page screenshot (pages), else the viewport (sheets). */
const SCREENS = [
  { name: 'today', hash: '#/', full: true },
  { name: 'history', hash: '#/history', full: true },
  { name: 'products', hash: '#/products', full: true },
  { name: 'recipes', hash: '#/recipes', full: true },
  { name: 'weight', hash: '#/weight', full: true },
  { name: 'badges', hash: '#/badges', full: true },
  { name: 'badges-from-today', hash: '#/', open: async (p) => { await p.locator('a[href="#/badges"]').first().click(); } },
  { name: 'profile', hash: '#/profile', full: true },
  ...['goals', 'look', 'diary', 'data', 'connections', 'account', 'about'].map((s) => ({ name: `profile-${s}`, hash: `#/profile/${s}`, full: true })),
  { name: 'sheet-add-recent', hash: '#/', open: async (p, l) => { await btn(p, t(l, 'addTo', { meal: t(l, 'lunch') })).click(); await dialog(p).getByRole('tab', { name: t(l, 'tabRecent') }).click(); } },
  { name: 'sheet-add-search', hash: '#/', open: async (p, l) => { await btn(p, t(l, 'addTo', { meal: t(l, 'lunch') })).click(); await dialog(p).getByRole('tab', { name: t(l, 'tabSearch') }).click(); await dialog(p).getByRole('searchbox').fill('Joghurt'); } },
  { name: 'sheet-amount', hash: '#/', open: async (p, l) => { await btn(p, t(l, 'addTo', { meal: t(l, 'lunch') })).click(); await dialog(p).getByRole('tab', { name: t(l, 'tabRecent') }).click(); await dialog(p).locator('button').filter({ hasText: /(zuletzt|last) [0-9][0-9,.]* ?(g|ml)\b/i }).first().click(); } },
  { name: 'sheet-add-empty', hash: '#/', open: async (p, l) => { await btn(p, t(l, 'addTo', { meal: t(l, 'lunch') })).click(); } },
  { name: 'sheet-scan-button', hash: '#/', open: async (p, l) => { await p.getByRole('button', { name: t(l, 'navScan') }).first().click(); } },
  { name: 'sheet-workout', hash: '#/', open: async (p, l) => { await btn(p, t(l, 'actAddWorkout')).click(); } },
  { name: 'sheet-help', hash: '#/', open: async (p, l) => {
    const direct = p.getByRole('button', { name: t(l, 'hlpOpen'), exact: true });
    if (await direct.first().isVisible()) await direct.first().click();
    else { await p.getByRole('button', { name: t(l, 'menuOpen'), exact: true }).first().click(); await p.getByRole('menuitem', { name: t(l, 'hlpOpen') }).click(); }
  } },
  { name: 'sheet-new-product', hash: '#/products', open: async (p, l) => { await btn(p, t(l, 'newProduct')).click(); } },
  { name: 'sheet-new-recipe', hash: '#/recipes', open: async (p, l) => { await p.getByRole('button', { name: t(l, 'newRecipe') }).first().click(); } },
  { name: 'sheet-product-detail', hash: '#/products', open: async (p) => { await p.locator('main button').filter({ hasText: /kcal/ }).first().click(); } },
];

// ---- the checks that run in the page ----------------------------------------------------------------------------------------------
function inPage(phone) {
  const out = [];
  const vw = innerWidth, vh = innerHeight;
  const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.getBoundingClientRect().width > 0);
  const root = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
      if (e.getAttribute('aria-hidden') === 'true' && e !== el) return false;
      if (e.tagName === 'DETAILS' && !e.open && !(el.tagName === 'SUMMARY' || el.closest('summary'))) return false;
    }
    // visually hidden (sr-only): a 1px box with clip
    const cs = getComputedStyle(el);
    if (r.width <= 2 && r.height <= 2) return false;
    if (cs.clip && cs.clip !== 'auto' && cs.position === 'absolute') return false;
    return true;
  };
  const path = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id) { s += `#${e.id}`; parts.unshift(s); break; }
      const cls = [...e.classList].filter((c) => !c.startsWith('svelte-')).slice(0, 2);
      if (cls.length) s += `.${cls.join('.')}`;
      parts.unshift(s);
    }
    return parts.join(' > ');
  };
  const label = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  const add = (kind, el, extra = {}) => out.push({ kind, sel: path(el), text: label(el), rect: rect(el), ...extra });
  // inside a horizontal scroller on purpose (chips rows etc.)
  const inScroller = (el) => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const ox = getComputedStyle(e).overflowX; if ((ox === 'auto' || ox === 'scroll') && e.scrollWidth > e.clientWidth + 1) return true; } return false; };

  // 1. the page scrolls sideways
  if (document.documentElement.scrollWidth > vw + 1) out.push({ kind: 'page-scrolls-sideways', sel: 'html', text: `${document.documentElement.scrollWidth}px > ${vw}px`, rect: { x: 0, y: 0, w: document.documentElement.scrollWidth, h: 0 } });

  const all = [...root.querySelectorAll('*')].filter(shown);
  const interactive = all.filter((el) => el.matches('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], summary'));

  for (const el of all) {
    // 2. text cut off by its own box
    const cs = getComputedStyle(el);
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (hasText && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' && el.tagName !== 'SELECT') {
      const clipX = cs.overflowX !== 'visible', clipY = cs.overflowY !== 'visible';
      if (clipX && el.scrollWidth > el.clientWidth + 1) add('text-cut', el, { how: cs.textOverflow === 'ellipsis' ? 'ellipsis' : 'clipped', need: el.scrollWidth, have: el.clientWidth });
      else if (clipY && el.scrollHeight > el.clientHeight + 2 && cs.webkitLineClamp === 'none') add('text-cut', el, { how: 'clipped-vertical', need: el.scrollHeight, have: el.clientHeight });
      // text wider than the viewport / out to the right
      const r = el.getBoundingClientRect();
      if ((r.right > vw + 1 || r.left < -1) && !inScroller(el) && cs.position !== 'fixed') add('off-screen', el, { right: Math.round(r.right) });
    }
  }

  for (const el of interactive) {
    const r = el.getBoundingClientRect();
    // 3. small tap targets on the phone (Apple: 44pt; WCAG 2.5.8 minimum 24px). Inline links in running text are exempt.
    if (phone) {
      const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.parentElement && el.parentElement.innerText.trim().length > el.innerText.trim().length + 10;
      const m = Math.min(r.width, r.height);
      if (!inline && m < 32 && el.type !== 'range') add('small-target', el, { size: `${Math.round(r.width)}×${Math.round(r.height)}`, severe: m < 24 });
    }
    // 3b. a button whose own text sticks out of it (into the neighbour)
    for (const c of el.querySelectorAll('*')) {
      if (![...c.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !shown(c)) continue;
      const range = document.createRange(); range.selectNodeContents(c); const q = range.getBoundingClientRect();
      if (q.right > r.right + 1 || q.left < r.left - 1) add('sticks-out', c, { by: `${Math.round(Math.max(q.right - r.right, r.left - q.left))}px` });
    }
    // 4. covered: the element at its centre is something else (not itself, not inside it); only for elements on screen
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (cx > 0 && cy > 0 && cx < vw && cy < vh) {
      const top = document.elementFromPoint(cx, cy);
      const pinned = (n) => { for (let e = n; e && e !== document.body; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
      if (top && top !== el && !el.contains(top) && !top.contains(el) && !pinned(top) && !(el.tagName === 'INPUT' && el.labels && [...el.labels].some((l) => l.contains(top)))) {
        add('covered', el, { by: path(top), byText: label(top) });
      }
    }
    if ((r.right > vw + 1 || r.left < -1) && !inScroller(el)) add('off-screen', el, { right: Math.round(r.right) });
  }

  // 5. texts that overlap each other (leaf elements with text, not nested)
  const leaves = all.filter((el) => { const c = getComputedStyle(el); return [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && c.position !== 'fixed' && c.overflowX === 'visible' && c.overflowY === 'visible'; });
  const boxes = leaves.map((el) => {
    const range = document.createRange(); range.selectNodeContents(el);
    return { el, r: range.getBoundingClientRect() };
  }).filter((b) => b.r.width > 2 && b.r.height > 2).slice(0, 700);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (ox > 3 && oy > 3) add('text-overlap', a.el, { with: path(b.el), withText: label(b.el) });
  }

  // 6. leaked keys / placeholders / broken values in visible text
  const text = root.innerText;
  for (const [re, kind] of [[/\{[a-z]\w*\}/g, 'placeholder'], [/\b(NaN|undefined|Invalid Date|\[object Object\])\b/g, 'broken-value'], [/(^|\s)[a-z]+[A-Z][a-zA-Z]{3,}(?=\s|$)/g, 'raw-key']]) {
    for (const m of new Set(text.match(re) ?? [])) out.push({ kind, sel: '', text: m.trim(), rect: null });
  }
  return { findings: out, dialog: dialogs.length > 0 };
}

let browser; const api = apiClient();
before(async () => {
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--disable-gpu', '--no-sandbox'], headless: true });
  if (process.env.MW_AUDIT_FRESH) return; // first start: welcome sheet, tour, empty diary
  await api('PATCH', 'me/settings', { tour_seen: true });
  if (!APP) await api('POST', 'me/demo-data', { days: 45 }).catch((e) => console.log('# demo data:', e.message));
});
after(() => browser?.close());

test('UI audit: all views and sheets in 8 variants', { timeout: 30 * 60_000 }, async () => {
  const results = [];
  const only = process.env.MW_AUDIT_VARIANTS?.split(',');
  for (const v of VARIANTS) {
    if (only && !only.includes(`${v.device}-${v.lang}-${v.scheme}`)) continue;
    const id = `${v.device}-${v.lang}-${v.scheme}`;
    const context = await browser.newContext({ baseURL: BASE, locale: v.lang === 'de' ? 'de-DE' : 'en-US', colorScheme: v.scheme, timezoneId: 'Europe/Berlin', ...DEVICES[v.device] });
    if (APP) await context.addInitScript({ content: rf(new URL('../app/init.js', import.meta.url), 'utf8') });
    for (const s of SCREENS) {
      const page = await context.newPage();
      const problems = [];
      page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 200)}`); });
      page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(BASE, '')}`); });
      // a badge moment covers the page: click it away
      await page.addLocatorHandler(page.getByRole('button', { name: /^(Continue|Weiter)$/ }), (b) => b.click());
      let error = null;
      try {
        await page.goto(`/${s.hash}`);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(400);
        if (s.open) { await s.open(page, v.lang); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500); }
      } catch (e) { error = e.message.split('\n')[0]; }
      let checks = { findings: [], dialog: false };
      try {
        checks = await page.evaluate(inPage, v.device === 'phone');
        await page.evaluate(AXE);
        const axe = await page.evaluate(async () => {
          const ctx = document.querySelector('[role="dialog"]') ? [...document.querySelectorAll('[role="dialog"]')].pop() : document;
          const r = await window.axe.run(ctx, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'], resultTypes: ['violations', 'incomplete'] });
          window.__axeIncomplete = r.incomplete.filter((x) => x.id === 'color-contrast').reduce((n, x) => n + x.nodes.length, 0);
          return r.violations.map((x) => ({ id: x.id, impact: x.impact, help: x.help, nodes: x.nodes.slice(0, 8).map((n) => ({ target: n.target.join(' '), summary: (n.failureSummary || '').split('\n').slice(1, 2).join(' ').slice(0, 160), html: n.html.slice(0, 120) })) }));
        });
        checks.contrastUndetermined = await page.evaluate(() => window.__axeIncomplete);
        for (const a of axe) checks.findings.push({ kind: `axe:${a.id}`, impact: a.impact, sel: a.nodes.map((n) => n.target).join(' | ').slice(0, 300), text: a.help, nodes: a.nodes, rect: null });
      } catch (e) { error = error ?? `checks: ${e.message.split('\n')[0]}`; }
      const shot = `shots/${id}--${s.name}.png`;
      const shots = [shot];
      if (s.full && v.device === 'phone') {
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        const vh = DEVICES.phone.viewport.height;
        for (let i = 0, y = 0; y < height && i < 6; i++, y += vh - 120) {
          await page.evaluate((y) => scrollTo(0, y), y); await page.waitForTimeout(150);
          const f = i ? shot.replace('.png', `-${i + 1}.png`) : shot;
          await page.screenshot({ path: `${OUT}/${f}` }).catch(() => {});
          if (i) shots.push(f);
        }
      } else await page.screenshot({ path: `${OUT}/${shot}`, fullPage: !!s.full }).catch(() => {});
      results.push({ variant: id, ...v, screen: s.name, shot, shots, error, problems, dialog: checks.dialog, contrastUndetermined: checks.contrastUndetermined ?? null, findings: checks.findings });
      console.log(`# ${id} ${s.name}: ${checks.findings.length} findings${error ? ` ERROR ${error}` : ''}${problems.length ? ` problems ${problems.length}` : ''}`);
      await page.close();
    }
    await context.close();
  }
  writeFileSync(`${OUT}/findings.json`, JSON.stringify(results, null, 1));
});
