// The typical piece sizes of basic foods (core/pieces.ts): the list is sound, every code exists in BLS 4.0, a basic food gets its
// piece as a "default" in search results and as a food, and a person's own piece always wins.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { DEFAULT_PIECES, defaultPiece, defaultPieceListed, defaultPieceOut } from '../core/pieces.ts';
import { blsDefaultPiece } from '../core/foodView.ts';
import { openLocal } from '../app/localHost.ts';
import { buildBlsFixture, nodeBridge } from './appBridge.ts';

const schemaSql = readFileSync(new URL('../core/schema.sql', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'mw-pieces-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const json = (a: { body: Uint8Array | null }) => JSON.parse(new TextDecoder().decode(a.body!));
const JSON_HEADERS = { 'content-type': 'application/json', 'x-mahlwerk-request': '1' };
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

test('the list is sound: weight above 0 up to 2000 g, labels up to 30 characters, no code twice, codes look like BLS codes', () => {
  assert.ok(DEFAULT_PIECES.size >= 200, `only ${DEFAULT_PIECES.size} entries`);
  assert.equal(defaultPieceListed(), DEFAULT_PIECES.size, 'a code is listed twice');
  for (const [code, p] of DEFAULT_PIECES) {
    assert.match(code, /^[A-Z][0-9A-Z]{6}$/, code);
    assert.ok(p.grams > 0 && p.grams <= 2000, `${code}: ${p.grams} g`);
    for (const label of [p.label_de, p.label_en]) {
      assert.ok(label.trim() === label && label !== '' && [...label].length <= 30, `${code}: label "${label}"`);
    }
  }
});

test('lookup by code: unknown, empty and a null code have none; the API shape carries both labels and the default mark', () => {
  assert.equal(defaultPiece('B511000')?.label_de, 'Brötchen');
  assert.equal(defaultPiece('ZZZZZZZ'), null);
  assert.equal(defaultPiece(''), null);
  assert.equal(defaultPiece(null), null);
  assert.deepEqual(defaultPieceOut('F110100'), { label: 'Apfel', label_en: 'Apple', grams: 160, source: 'default' });
  assert.equal(defaultPieceOut('nothing'), null);
});

test('the default piece is attached only to a BLS food (external_id "bls:CODE"), never to other sources', () => {
  assert.deepEqual(blsDefaultPiece('bls', 'bls:F110100'), { label: 'Apfel', label_en: 'Apple', grams: 160, source: 'default' });
  assert.equal(blsDefaultPiece('bls', 'bls:ZZZZZZZ'), null);
  assert.equal(blsDefaultPiece('bls', null), null);
  assert.equal(blsDefaultPiece('own', 'bls:F110100'), null);
  assert.equal(blsDefaultPiece('openfoodfacts', null), null);
});

test('through the API: search shows it, adopting keeps it, an own piece wins, removing it brings the default back', async () => {
  const bls = join(dir, 'bls.db');
  buildBlsFixture(bls);
  const native = nodeBridge({ main: join(dir, 'main.db'), bls, catalog: join(dir, 'none.db') });
  const { dispatch } = await openLocal({ bridge: native.bridge, schemaSql });
  const hits = json(await dispatch('GET', '/api/v1/catalog', '?q=apfel', {}));
  assert.deepEqual(hits[0].piece, { label: 'Apfel', label_en: 'Apple', grams: 160, source: 'default' });
  assert.equal(json(await dispatch('GET', '/api/v1/catalog', '?q=hafer', {}))[0].piece.grams, 40);
  const adopted = await dispatch('POST', '/api/v1/catalog/adopt', '', JSON_HEADERS, enc({ source: 'bls', code: 'F110100' }));
  assert.equal(adopted.status, 201);
  const food = json(adopted);
  assert.equal(food.external_id, 'bls:F110100');
  assert.deepEqual(food.piece, { label: 'Apfel', label_en: 'Apple', grams: 160, source: 'default' });
  assert.deepEqual(json(await dispatch('GET', `/api/v1/foods/${food.id}`, '', {})).piece, food.piece); // a reload
  assert.deepEqual(json(await dispatch('POST', '/api/v1/catalog/adopt', '', JSON_HEADERS, enc({ source: 'bls', code: 'F110100' }))).piece, food.piece); // the 200
  // every other way a food reaches the app: the list of foods and the recent ones (after an entry)
  const entry = await dispatch('POST', '/api/v1/diary/2026-11-20/entries', '', JSON_HEADERS, enc({ food_id: food.id, meal: 'snack', amount: 150 }));
  assert.equal(entry.status, 201, new TextDecoder().decode(entry.body!));
  const recent = json(await dispatch('GET', '/api/v1/foods/recent', '', {}));
  assert.deepEqual(recent[0].food.piece, food.piece);
  assert.deepEqual(json(await dispatch('GET', '/api/v1/foods', '', {})).find((f: any) => f.id === food.id).piece, food.piece);
  // an own piece wins and is a plain piece (no default mark, no English label)
  const own = await dispatch('PUT', `/api/v1/foods/${food.id}/piece`, '', JSON_HEADERS, enc({ label: 'Riesenapfel', grams: 230 }));
  assert.equal(own.status, 200);
  assert.deepEqual(json(own).piece, { label: 'Riesenapfel', grams: 230 });
  assert.deepEqual(json(await dispatch('GET', `/api/v1/foods/${food.id}`, '', {})).piece, { label: 'Riesenapfel', grams: 230 });
  assert.equal((await dispatch('DELETE', `/api/v1/foods/${food.id}/piece`, '', JSON_HEADERS)).status, 204);
  assert.deepEqual(json(await dispatch('GET', `/api/v1/foods/${food.id}`, '', {})).piece, food.piece); // back to the typical piece
  // stored under the German name: hidden from the catalogue hits only when the stored one is found by the same text
  assert.ok(!json(await dispatch('GET', '/api/v1/catalog', '?q=apfel', {})).some((h: any) => h.code === 'F110100'));
  assert.ok(json(await dispatch('GET', '/api/v1/catalog', '?q=apple', {})).some((h: any) => h.code === 'F110100'));
  // milk: a glass
  const milk = json(await dispatch('POST', '/api/v1/catalog/adopt', '', JSON_HEADERS, enc({ source: 'bls', code: 'M111200' })));
  assert.equal(milk.piece.label, 'Glas');
  native.close();
});

// The codes against the real BLS 4.0 file, once per run when it is at hand (MAHLWERK_BLS_DB points at the file).
const REAL = process.env.MAHLWERK_BLS_DB;
test('every code of the list exists in the BLS catalogue', { skip: REAL && existsSync(REAL) ? false : 'set MAHLWERK_BLS_DB to the BLS catalogue file to check the codes' }, () => {
  const db = new DatabaseSync(REAL!, { readOnly: true });
  const has = db.prepare("SELECT 1 FROM product WHERE source = 'bls' AND code = ?");
  const missing = [...DEFAULT_PIECES.keys()].filter((code) => !has.get(code));
  db.close();
  assert.deepEqual(missing, []);
});
