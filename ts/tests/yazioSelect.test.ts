// The choice of areas of the Yazio import (core/yazio.ts `Selection`, core/store/imports.ts `skip_*`, core/yazioLive.ts `weights`):
// only chosen areas are written, a deselected area stays untouched in a refresh too (no updates, no removals), no choice means everything,
// and a sign-in without weights asks for no weights.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { runImportFrom } from '../core/yazio.ts';
import { Credentials, Fetcher } from '../core/yazioLive.ts';
import { RefreshChanged } from '../core/store/imports.ts';
import type { Outgoing } from '../core/outgoing.ts';
import { makeWorld, type World } from './cookidooHarness.ts';

const worlds: World[] = [];
after(async () => { for (const w of worlds) await w.close(); });

const OATS = { name: 'Oats', producer: 'Acme', base_unit: 'g', servings: [], nutrients: { 'energy.energy': 3.73, 'nutrient.carb': 0.5954, 'nutrient.fat': 0.07, 'nutrient.protein': 0.135 } };
const GOALS = { 'energy.energy': 2000, 'nutrient.protein': 100, 'nutrient.carb': 250, 'nutrient.fat': 70, water: 2500 };
const day = (o: { products?: unknown[]; trainings?: unknown[]; water?: number; steps?: number } = {}) => ({
  consumed: { products: o.products ?? [], recipe_portions: [], simple_products: [] }, exercises: { training: o.trainings ?? [], custom_training: [] },
  daily_summary: { ...(o.water !== undefined ? { water_intake: o.water } : {}), ...(o.steps !== undefined ? { steps: o.steps } : {}), goals: GOALS },
});
const oats = (id: string, amount: number) => ({ id, daytime: 'breakfast', date: '2026-03-10T08:00:00+01:00', product_id: 'p-oats', amount });
const run = (id: string, minutes: number) => ({ id, name: 'running', duration: minutes, energy: 300, date: '2026-03-10T07:00:00+01:00' });
const files = (days: Record<string, unknown>, weights: Record<string, number> = {}) => ({ 'days.json': days, 'products.json': { products: { 'p-oats': OATS }, recipes: {} }, 'weight.json': weights });
const PERIOD = { first_day: '2026-03-09', last_day: '2026-03-11' };
const empty = (): Record<string, unknown> => ({ '2026-03-09': day(), '2026-03-10': day(), '2026-03-11': day() });
const full = (o: Parameters<typeof day>[0] = {}) => files({ ...empty(), '2026-03-10': day({ products: [oats('e1', 80)], trainings: [run('t1', 30)], water: 1500, steps: 8000, ...o }) }, { '2026-03-10': 80 });

async function setup() {
  const w = await makeWorld({ on: false });
  worlds.push(w);
  await w.ann.get('/api/v1/me');
  const id = (await w.ctx.db.get<any>("SELECT id FROM user WHERE username = 'ann'"))!.id as number;
  return { db: w.ctx.db, id };
}
const count = async (db: any, table: string) => (await db.get(`SELECT count(*) AS n FROM ${table}`))!.n as number;
const TABLES = ['diary_entry', 'food', 'weight', 'water', 'activity_day', 'workout', 'goal'] as const;
const counts = async (db: any) => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await count(db, t)])));

test('no selection imports everything, an empty selection too', async () => {
  for (const select of [undefined, null, {}]) {
    const { db, id } = await setup();
    const before = await counts(db);
    const s = await runImportFrom(db, id, full(), false, false, 'test', null, null, select ?? null);
    assert.deepEqual([s.total_entries, s.weights, s.water, s.activity_days, s.workouts, s.goal_set], [1, 1, 1, 1, 1, true]);
    const after = await counts(db);
    for (const t of ['diary_entry', 'food', 'weight', 'water', 'activity_day', 'workout'] as const) assert.equal(after[t]! - before[t]!, 1, t);
    assert.equal(after.goal! - before.goal!, 1);
  }
});

test('only the chosen areas are written (every area on its own off)', async () => {
  const table = { meals: ['diary_entry', 'food'], weight: ['weight'], water: ['water'], activity: ['activity_day'], workouts: ['workout'], goal: ['goal'] } as const;
  for (const area of Object.keys(table) as (keyof typeof table)[]) {
    const { db, id } = await setup();
    const before = await counts(db);
    const dry = await runImportFrom(db, id, full(), false, true, 'test', null, null, { [area]: false });
    const s = await runImportFrom(db, id, full(), false, false, 'test', null, null, { [area]: false });
    const after = await counts(db);
    for (const t of TABLES) assert.equal(after[t]! - before[t]!, (table[area] as readonly string[]).includes(t) ? 0 : 1, `${area} off: ${t}`);
    assert.equal(dry.total_entries, s.total_entries, `${area}: dry run equals import`);
    const none = { meals: s.total_entries + s.foods_created, weight: s.weights, water: s.water, activity: s.activity_days, workouts: s.workouts, goal: Number(s.goal_set) }[area];
    assert.equal(none, 0, `${area} counts 0`);
  }
});

test('only chosen areas: all off writes nothing and leaves no batch; all_products does not create foods without meals', async () => {
  const { db, id } = await setup();
  const before = await counts(db);
  const s = await runImportFrom(db, id, full(), true, false, 'test', null, null, { meals: false, weight: false, water: false, activity: false, workouts: false, goal: false });
  assert.deepEqual(await counts(db), before);
  assert.equal(s.batch_id, null);
});

test('refresh with deselected areas leaves them untouched: no updates, no removals', async () => {
  const { db, id } = await setup();
  await runImportFrom(db, id, full());
  const snapshot = async () => ({
    e: await db.all('SELECT external_id, amount FROM diary_entry ORDER BY id'), w: await db.all('SELECT day, kg FROM weight'), n: await db.all('SELECT day, ml FROM water'),
    a: await db.all('SELECT day, steps FROM activity_day'), t: await db.all('SELECT external_id, minutes FROM workout'),
  });
  const before = await snapshot();
  // Yazio now says: entry changed and gone elsewhere, workout gone, other values changed
  const next = files({ ...empty(), '2026-03-10': day({ products: [oats('e1', 200), oats('e2', 10)], trainings: [], water: 900, steps: 100 }) }, { '2026-03-10': 70 });
  const off = { meals: false, weight: false, water: false, activity: false, workouts: false };
  const dry = await runImportFrom(db, id, next, false, true, 'test', PERIOD, null, off);
  assert.deepEqual([dry.total_entries, dry.entries_updated, dry.entries_removed, dry.workouts_updated, dry.workouts_removed, dry.weights_updated, dry.water_updated, dry.activity_updated], [0, 0, 0, 0, 0, 0, 0, 0]);
  await runImportFrom(db, id, next, false, false, 'test', PERIOD, [0, 0], off);
  assert.deepEqual(await snapshot(), before);
  // the same request without the choice does change and remove them (the guard of the test above is real)
  const all = await runImportFrom(db, id, next, false, true, 'test', PERIOD);
  assert.deepEqual([all.entries_updated, all.workouts_removed, all.weights_updated, all.water_updated, all.activity_updated], [1, 1, 1, 1, 1]);
});

test('refresh with one area deselected still handles the others; removals are checked against the choice', async () => {
  const { db, id } = await setup();
  await runImportFrom(db, id, full());
  const next = files({ ...empty(), '2026-03-10': day({ products: [], trainings: [], water: 1500, steps: 8000 }) }, { '2026-03-10': 80 });
  // meals off: the entry that Yazio dropped stays; the shown removal count for entries is 0, the workout is still removed
  await assert.rejects(runImportFrom(db, id, next, false, false, 'test', PERIOD, [1, 1], { meals: false }), RefreshChanged);
  await assert.rejects(runImportFrom(db, id, next, false, false, 'test', PERIOD, [0, 0], { meals: false }), RefreshChanged);
  assert.equal(await count(db, 'diary_entry'), 1);
  assert.equal(await count(db, 'workout'), 1);
  const s = await runImportFrom(db, id, next, false, false, 'test', PERIOD, [0, 1], { meals: false });
  assert.deepEqual([s.entries_removed, s.workouts_removed], [0, 1]);
  assert.equal(await count(db, 'diary_entry'), 1);
  assert.equal(await count(db, 'workout'), 0);
  // workouts off: the entry is removed, workouts are not part of the check
  const { db: db2, id: id2 } = await setup();
  await runImportFrom(db2, id2, full());
  const s2 = await runImportFrom(db2, id2, next, false, false, 'test', PERIOD, [1, 0], { workouts: false });
  assert.deepEqual([s2.entries_removed, s2.workouts_removed], [1, 0]);
  assert.equal(await count(db2, 'diary_entry'), 0);
  assert.equal(await count(db2, 'workout'), 1);
});

test('an empty weight file in a refresh deletes and changes nothing', async () => {
  const { db, id } = await setup();
  await runImportFrom(db, id, full());
  const s = await runImportFrom(db, id, files({ ...empty(), '2026-03-10': day({ products: [oats('e1', 80)], trainings: [run('t1', 30)], water: 1500, steps: 8000 }) }, {}), false, false, 'test', PERIOD);
  assert.deepEqual([s.weights, s.weights_updated], [0, 0]);
  assert.deepEqual((await db.all('SELECT day, kg FROM weight')).map((r) => [r.day, r.kg]), [['2026-03-10', 80]]);
});

// ---- the fetcher without weights ----

function service(days: Record<string, any>, asked: string[]): Outgoing {
  return {
    resolve: async () => [],
    fetch: async (_purpose, req) => {
      const url = new URL(req.url);
      const path = url.pathname.replace('/v15', '');
      asked.push(path);
      const reply = (status: number, body: unknown) => ({ status, headers: {}, body: new TextEncoder().encode(JSON.stringify(body)) });
      if (path === '/oauth/token') return reply(200, { access_token: 'tok' });
      const d = url.searchParams.get('date') ?? '';
      if (path === '/user/consumed-items') return days[d] ? reply(200, days[d].consumed) : reply(404, {});
      if (path === '/user/exercises') return days[d] ? reply(200, days[d].exercises) : reply(404, {});
      if (path === '/user/widgets/daily-summary') return days[d] ? reply(200, days[d].daily_summary) : reply(404, {});
      if (path.startsWith('/products/')) return reply(200, OATS);
      if (path === '/user/bodyvalues/weight/last') return reply(200, d >= '2026-03-10' ? { value: 80 } : {});
      return reply(404, {});
    },
  } as Outgoing;
}
const fetcher = (out: Outgoing) => new Fetcher(out, ['id', 'secret'], { sleep: async () => {}, today: () => ({ year: 2026, month: 3, iso: '2026-03-11' }) });
const progress = () => ({ phase: 'login', done: 0, total: 0, requests: 0, bytes: 0, cancelled: false });

test('a refresh fetch without weights makes no weight requests and delivers an empty weight file', async () => {
  const days = { ...empty(), '2026-03-10': day({ products: [oats('e1', 80)] }) };
  const withW: string[] = [], without: string[] = [];
  const a = await fetcher(service(days, withW)).run(new Credentials('a@b.de', 'x'), 12, progress(), 3);
  const p = progress();
  const b = await fetcher(service(days, without)).run(new Credentials('a@b.de', 'x'), 12, p, 3, false);
  assert.ok(withW.some((x) => x.includes('bodyvalues')));
  assert.ok(!without.some((x) => x.includes('bodyvalues')));
  assert.notEqual(p.phase, 'weights');
  assert.deepEqual(Object.keys(a['weight.json']).slice(0, 1), ['2026-03-10']);
  assert.deepEqual(Object.keys(b['weight.json']), []);
  assert.deepEqual(Object.keys(b['days.json']), Object.keys(a['days.json']));
});

// ---- over HTTP: the selection of the request body ----

test('confirm takes `select` from the request; without it everything is imported', async () => {
  for (const select of [{ meals: false, goal: false, water: false }, undefined]) {
    const w = await makeWorld({ on: false });
    worlds.push(w);
    for (const [name, body] of Object.entries(full())) assert.equal((await w.ann.put(`/api/v1/me/yazio/files/${name}`, body)).status, 200);
    const pv = (await w.ann.post('/api/v1/me/yazio/preview', select ? { select } : {})).json;
    const done = await w.ann.post('/api/v1/me/yazio/confirm', { token: pv.token, ...(select ? { select } : {}) });
    assert.equal(done.status, 200, done.text);
    if (select) assert.deepEqual([done.json.entries_total, done.json.water, done.json.goal_set, done.json.weights, done.json.activity_days, done.json.workouts], [0, 0, false, 1, 1, 1]);
    else assert.deepEqual([done.json.entries_total, done.json.water, done.json.goal_set, done.json.weights, done.json.activity_days, done.json.workouts], [1, 1, true, 1, 1, 1]);
  }
});
