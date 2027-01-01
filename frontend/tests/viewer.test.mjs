import test from 'node:test';
import assert from 'node:assert/strict';
import { isStale, mayWrite, readViewer } from '../src/lib/viewer.ts';

test('the native side says whether this is a viewer', () => {
  assert.equal(readViewer(undefined), null);
  assert.equal(readViewer({ model: 'iPad' }), null);
  assert.equal(readViewer({ viewer: null }), null);
  assert.deepEqual(readViewer({ viewer: { state: 'ready', as_of: '2027-01-01T18:42:00+01:00', health: 'ok' } }), { state: 'ready', as_of: '2027-01-01T18:42:00+01:00', health: 'ok' });
  assert.deepEqual(readViewer({ viewer: { state: 'new thing', as_of: 'soon', health: 3 } }), { state: 'loading', as_of: null, health: null });
});

test('what may still be written', () => {
  assert.ok(mayWrite('GET', 'diary/2027-01-01', true));
  for (const [m, p] of [['POST', 'diary/2027-01-01/entries'], ['PUT', 'weights/2027-01-01'], ['POST', 'water/2027-01-01'], ['DELETE', 'foods/3'], ['POST', 'me/import/confirm'], ['PUT', 'me/goal'], ['POST', 'me/tokens'], ['POST', 'cookidoo/adopt']]) {
    assert.equal(mayWrite(m, p, false), false, p);
    assert.equal(mayWrite(m, p, true), false, p);
  }
  for (const [m, p] of [['POST', 'auth/login'], ['POST', 'auth/logout'], ['PATCH', 'me'], ['PATCH', 'me/settings'], ['PATCH', 'admin/users/x']]) {
    assert.equal(mayWrite(m, p, false), true, p);
    assert.equal(mayWrite(m, p, true), false, p);
  }
});

test('data older than three days is called old', () => {
  const now = Date.parse('2027-01-05T12:00:00Z');
  assert.equal(isStale(null, now), false);
  assert.equal(isStale('2027-01-02T13:00:00Z', now), false);
  assert.equal(isStale('2027-01-02T11:00:00Z', now), true);
});
