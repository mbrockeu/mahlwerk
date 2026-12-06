// The meals over time in the insights (series[].meals): kcal of each meal per LOGGED day of a bucket, null for a bucket without
// logged days; the previous period (compare) carries them too.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openLocal } from '../app/localHost.ts';
import { nodeBridge } from './appBridge.ts';

const schemaSql = readFileSync(new URL('../core/schema.sql', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'mw-meal-series-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const json = (a: { body: Uint8Array | null }) => JSON.parse(new TextDecoder().decode(a.body!));
const H = { 'content-type': 'application/json', 'x-mahlwerk-request': '1' };
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

test('series carry kcal per meal and logged day, by week', async () => {
  const native = nodeBridge({ main: join(dir, 'main.db') });
  const { dispatch } = await openLocal({ bridge: native.bridge, schemaSql });
  const made = await dispatch('POST', '/api/v1/foods', '', H, enc({ name: 'Testkost', unit: 'g', per_100: { kcal: 100, protein: 1, carbs: 1, fat: 1 } }));
  const id = json(made).id;
  const log = async (day: string, meal: string, grams: number) => {
    const r = await dispatch('POST', `/api/v1/diary/${day}/entries`, '', H, enc({ food_id: id, meal, amount: grams }));
    assert.equal(r.status, 201);
  };
  // week of Mon 2026-11-02: two logged days (breakfast 300 + 500 kcal, dinner 800 on one day only)
  await log('2026-11-02', 'breakfast', 300);
  await log('2026-11-03', 'breakfast', 500);
  await log('2026-11-03', 'dinner', 800);
  // week of 2026-11-09: nothing; week of 2026-11-16: one day with snacks twice
  await log('2026-11-18', 'snack', 150);
  await log('2026-11-18', 'snack', 50);
  const res = await dispatch('GET', '/api/v1/insights', '?from=2026-11-02&to=2026-11-22&granularity=week&compare=previous', {});
  assert.equal(res.status, 200, new TextDecoder().decode(res.body!));
  const body = json(res);
  assert.equal(body.granularity, 'week');
  const weeks = body.series.map((s: any) => [s.start, s.logged_days, s.meals]);
  assert.deepEqual(weeks, [
    ['2026-11-02', 2, { breakfast: 400, lunch: 0, dinner: 400, snack: 0 }], // per logged day: (300+500)/2 and 800/2
    ['2026-11-09', 0, { breakfast: null, lunch: null, dinner: null, snack: null }],
    ['2026-11-16', 1, { breakfast: 0, lunch: 0, dinner: 0, snack: 200 }],
  ]);
  // the meals of a bucket add up to its kcal per logged day
  for (const s of body.series) if (s.logged_days) assert.equal(Object.values(s.meals as Record<string, number>).reduce((a, b) => a + b, 0), s.kcal);
  // the previous period has series with meals as well (empty there)
  assert.ok(body.previous.series.every((s: any) => 'meals' in s));
  native.close();
});
