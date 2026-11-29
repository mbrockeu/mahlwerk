// The pure helpers of pieces ("2 × slice"): lib/piece.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPiece, gramsToPieces, isDefaultPiece, isHalfMultiple, pieceLabel, piecesText, piecesToGrams, splitGrams, startAmount, startInPieces } from '../src/lib/piece.ts';

test('pieces become grams and back', () => {
  assert.equal(piecesToGrams(2, 25), 50);
  assert.equal(piecesToGrams(1.5, 25), 37.5);
  assert.equal(piecesToGrams(3, 33.333), 99.999);
  assert.equal(gramsToPieces(50, 25), 2);
  assert.equal(gramsToPieces(60, 25), 2.4);
});

test('a whole or half number of pieces is recognised', () => {
  assert.equal(isHalfMultiple(50, 25), true);
  assert.equal(isHalfMultiple(37.5, 25), true);
  assert.equal(isHalfMultiple(12.5, 25), true);
  assert.equal(isHalfMultiple(60, 25), false);
  assert.equal(isHalfMultiple(10, 25), false);  // less than half a piece
  assert.equal(isHalfMultiple(99.999, 33.333), true);  // rounded amounts still count
  assert.equal(isHalfMultiple(0, 25), false);
  assert.equal(isHalfMultiple(50, 0), false);
});

test('the text of a count has the same pattern in every language', () => {
  assert.equal(piecesText(2, 'Scheibe'), '2 × Scheibe');
  assert.equal(piecesText(1.5, 'Slice', (n) => String(n).replace('.', ',')), '1,5 × Slice');
});

test('a piece is accepted only as the server would accept it', () => {
  assert.deepEqual(checkPiece('  Scheibe ', 25), { label: 'Scheibe', grams: 25 });
  assert.equal(checkPiece('', 25), null);
  assert.equal(checkPiece('   ', 25), null);
  assert.equal(checkPiece('x'.repeat(31), 25), null);
  assert.deepEqual(checkPiece('x'.repeat(30), 5000), { label: 'x'.repeat(30), grams: 5000 });
  assert.equal(checkPiece('Scheibe', 0), null);
  assert.equal(checkPiece('Scheibe', 5001), null);
  assert.equal(checkPiece('Scheibe', null), null);
  assert.equal(checkPiece('Scheibe', NaN), null);
});

test('a share of a whole: total divided into parts, some eaten', () => {
  assert.equal(splitGrams(1250, 8, 2), 312.5);
  assert.equal(splitGrams(1000, 3, 1), 333.333);
  assert.equal(splitGrams(1250, 8, 0.5), 78.125);  // half a slice
  assert.equal(splitGrams(1250, 8, 9), null);  // more than there was
  assert.equal(splitGrams(0, 8, 2), null);
  assert.equal(splitGrams(1250, 0, 2), null);
  assert.equal(splitGrams(null, 8, 2), null);
  assert.equal(splitGrams(20000, 2, 1), null);  // above 5000 g
});

test('the start amount: entry, asked-for amount, last time, one piece, serving, 100 – in this order', () => {
  const piece = { grams: 50 };
  assert.equal(startAmount({ entry: 80, requested: 60, last: 120, piece, serving: 30 }), 80);  // changing an entry keeps its amount
  assert.equal(startAmount({ requested: 60, last: 120, piece, serving: 30 }), 60);  // a suggestion's amount
  assert.equal(startAmount({ last: 120, piece, serving: 30 }), 120);  // eaten before: the last amount, with or without a piece
  assert.equal(startAmount({ last: 120, serving: 30 }), 120);
  assert.equal(startAmount({ piece, serving: 30 }), 50);  // one piece (own or typical)
  assert.equal(startAmount({ serving: 30 }), 30);
  assert.equal(startAmount({}), 100);
  assert.equal(startAmount({ entry: null, requested: undefined, last: null, piece: null, serving: null }), 100);
  assert.equal(startAmount({ last: 0, piece }), 50);  // nothing real was eaten: not a start
});

test('counting pieces from the start only when the amount is a whole or half number of them', () => {
  assert.equal(startInPieces(50, { grams: 50 }), true);
  assert.equal(startInPieces(75, { grams: 50 }), true);
  assert.equal(startInPieces(120, { grams: 50 }), false);
  assert.equal(startInPieces(100, null), false);
});

test('a typical piece has a label per language and is marked; a piece of one\'s own has one label', () => {
  const typical = { label: 'Brötchen', label_en: 'Roll', grams: 50, source: 'default' };
  assert.equal(pieceLabel(typical, 'de'), 'Brötchen');
  assert.equal(pieceLabel(typical, 'en'), 'Roll');
  assert.equal(pieceLabel({ label: 'Scheibe', grams: 25 }, 'en'), 'Scheibe');
  assert.equal(isDefaultPiece(typical), true);
  assert.equal(isDefaultPiece({ label: 'Scheibe', grams: 25 }), false);
  assert.equal(isDefaultPiece(null), false);
});
