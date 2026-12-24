import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spoonOfPiece, spoonsOf, spoonWeights } from '../src/lib/spoons.ts';

const g = (name, extra = {}) => spoonsOf({ name, unit: 'g', ...extra })?.grams ?? null;

test('spoons weigh what the food weighs; heaped ones hold more, liquids have none', () => {
  assert.deepEqual(g('Zucker weiß (Raffinadezucker/Weißzucker)'), { tl: 5, el: 15, tlh: 8, elh: 24 });
  assert.deepEqual(g('Weizen Mehl, Type 405'), { tl: 3, el: 10, tlh: 5, elh: 16 });
  assert.deepEqual(g('Honig'), { tl: 10, el: 20, tlh: 16, elh: 32 });
  assert.deepEqual(g('Olivenöl'), { tl: 4, el: 10 });
  assert.deepEqual(spoonsOf({ name: 'Olivenöl', unit: 'ml' }).grams, { tl: 5, el: 15 });
  assert.equal(g('Puderzucker').tl, 3); // the longest ending wins over "zucker"
});

test('only foods one takes by the spoon', () => {
  for (const yes of ['Bio Blütenhonig', 'Speisequark Magerstufe, Magerquark < 10 % Fett i. Tr.', 'Erdnussbutter/Erdnusscreme', 'Hafer Flocken', 'Chia-Samen',
    'Nuss-Nougat-Creme', 'Mandeln gemahlen', 'Kakaopulver', 'Peanut Butter', 'Rapsöl/Rüböl', 'Sauerrahm/Creme fraiche, 30 % Fett']) assert.ok(spoonWeights(yes), yes);
  for (const no of ['Honigmelone', 'Vollkornbrot mit Quark', 'Quark-Plunder', 'Butterkeks', 'Buttermilch', 'Sardinen in Öl', 'Chips Salz & Essig', 'Alkohol', 'Apfel roh',
    'Hafer Flocken, gekocht', 'Kaffee (Getränk) mit Zucker', 'Trinkjoghurt', 'Zuckermais', 'Erdnüsse geröstet Salz', 'Butterkäse', 'Reis poliert, roh', 'Quarkkuchen', 'Sahne-Windbeutel (Brandmasse)', 'Sesam-Krokant', 'Milchreis', '', null]) {
    assert.equal(spoonWeights(no), null, String(no));
  }
});

test('an own teaspoon or tablespoon sets all four; a typical one is no own value', () => {
  assert.equal(spoonOfPiece({ label: 'Teelöffel' }), 'tl');
  assert.equal(spoonOfPiece({ label: 'EL' }), 'el');
  assert.equal(spoonOfPiece({ label: 'Scheibe' }), null);
  const own = spoonsOf({ name: 'Zucker', unit: 'g', piece: { label: 'Teelöffel', grams: 4 } });
  assert.deepEqual(own, { grams: { tl: 4, el: 12, tlh: 6.5, elh: 19 }, own: true });
  assert.equal(spoonsOf({ name: 'Honig', unit: 'g', piece: { label: 'Teelöffel', grams: 10, source: 'default' } }).own, false);
  // a food the table does not know, but the person measures it by the spoon
  assert.equal(spoonsOf({ name: 'Omas Mischung', unit: 'g', piece: { label: 'EL', grams: 9 } }).grams.el, 9);
  assert.equal(spoonsOf({ name: 'Brot', unit: 'g', piece: { label: 'Scheibe', grams: 50 } }), null);
});
