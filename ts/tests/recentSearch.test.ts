// The search of the "Recent" tab (GET /api/v1/foods/recent?q=): every food the person ever logged, not only the last 20 and not
// reordered by meal; case, umlauts and accents do not matter; most recently used first, with the amount of that last entry.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openLocal } from '../app/localHost.ts';
import { foldText } from '../core/store/diary.ts';
import { nodeBridge } from './appBridge.ts';

const schemaSql = readFileSync(new URL('../core/schema.sql', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'mw-recent-q-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const json = (a: { body: Uint8Array | null }) => JSON.parse(new TextDecoder().decode(a.body!));
const H = { 'content-type': 'application/json', 'x-mahlwerk-request': '1' };
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

test('folding: case, umlauts written either way, accents and ß', () => {
  assert.equal(foldText('Müsli'), foldText('muesli'));
  assert.equal(foldText('Müsli'), foldText('MUSLI'));
  assert.equal(foldText('Crème fraîche'), foldText('creme fraiche'));
  assert.equal(foldText('Weißbrot'), foldText('weissbrot'));
});

test('the recent search finds old foods beyond the last 20, in any meal, newest use first, with the last amount', async () => {
  const native = nodeBridge({ main: join(dir, 'main.db') });
  const { dispatch } = await openLocal({ bridge: native.bridge, schemaSql });
  const food = async (name: string, brand: string | null = null) => {
    const r = await dispatch('POST', '/api/v1/foods', '', H, enc({ name, brand, unit: 'g', per_100: { kcal: 100, protein: 1, carbs: 1, fat: 1 } }));
    assert.equal(r.status, 201, new TextDecoder().decode(r.body!));
    return json(r).id as number;
  };
  const log = async (id: number, day: string, meal: string, amount: number) => {
    const r = await dispatch('POST', `/api/v1/diary/${day}/entries`, '', H, enc({ food_id: id, meal, amount }));
    assert.equal(r.status, 201, new TextDecoder().decode(r.body!));
  };
  // long ago, at dinner: a muesli and a cheese of a brand
  const muesli = await food('Müsli Nuss');
  const cheese = await food('Bergkäse', 'Alpenhof');
  await log(muesli, '2026-09-01', 'dinner', 60);
  await log(muesli, '2026-09-02', 'dinner', 75); // the last amount counts
  await log(cheese, '2026-09-03', 'snack', 30);
  // then 25 other foods at breakfast push both out of the plain recent list
  for (let i = 0; i < 25; i++) await log(await food(`Brot ${i}`), '2026-11-01', 'breakfast', 50 + i);
  const plain = json(await dispatch('GET', '/api/v1/foods/recent', '?limit=20&meal=breakfast', {}));
  assert.equal(plain.length, 20);
  assert.ok(!plain.some((r: any) => r.food.id === muesli), 'the plain list stays as it was (only the last 20)');

  const hit = json(await dispatch('GET', '/api/v1/foods/recent', '?limit=50&meal=breakfast&q=muesli', {}));
  assert.deepEqual(hit.map((r: any) => [r.food.id, r.last_amount, r.last_meal]), [[muesli, 75, 'dinner']]);
  assert.deepEqual(json(await dispatch('GET', '/api/v1/foods/recent', '?limit=50&q=MÜSLI', {})).map((r: any) => r.food.id), [muesli]);
  assert.deepEqual(json(await dispatch('GET', '/api/v1/foods/recent', '?limit=50&q=alpenhof', {})).map((r: any) => r.food.id), [cheese], 'the brand counts');
  assert.deepEqual(json(await dispatch('GET', '/api/v1/foods/recent', '?limit=50&q=nuss%20m%C3%BCsli', {})).map((r: any) => r.food.id), [muesli], 'all words, any order');
  assert.deepEqual(json(await dispatch('GET', '/api/v1/foods/recent', '?limit=50&q=pizza', {})), []);

  // newest use first, and the limit holds
  const bread = json(await dispatch('GET', '/api/v1/foods/recent', '?limit=5&q=brot', {}));
  assert.equal(bread.length, 5);
  assert.deepEqual(bread.map((r: any) => r.food.name), ['Brot 24', 'Brot 23', 'Brot 22', 'Brot 21', 'Brot 20']);
  // a blank search is the plain list
  assert.deepEqual(json(await dispatch('GET', '/api/v1/foods/recent', '?limit=20&meal=breakfast&q=%20', {})), plain);
  native.close();
});
