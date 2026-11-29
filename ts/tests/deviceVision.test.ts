// Photo recognition on the device (app/deviceVision.ts): the capabilities are asked once, the raw text of the Apple model goes through the
// same reading as a server model answer, `unavailable` and broken answers become clear failures. Fake native side as in appHost.test.ts.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { localFetch, openLocal } from '../app/localHost.ts';
import { nodeBridge } from './appBridge.ts';

const schemaSql = readFileSync(new URL('../core/schema.sql', import.meta.url), 'utf8');
const migrations = { 20: readFileSync(new URL('../core/migrations/v21.sql', import.meta.url), 'utf8'), 21: readFileSync(new URL('../core/migrations/v22.sql', import.meta.url), 'utf8') };
const dir = mkdtempSync(join(tmpdir(), 'mw-dv-'));
after(() => rmSync(dir, { recursive: true, force: true }));

// a JPEG header with a start-of-frame marker: 100 x 80 pixels (the core only reads the size)
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x50, 0x00, 0x64, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xd9]);
type Msg = Record<string, any>;
let n = 0;

/** The fake native side plus the two vision ops: `caps` undefined = an old app that does not know `capabilities`. */
async function app(native: { caps?: Msg | Error; vision?: (m: Msg) => any }) {
  const fake = nodeBridge({ main: join(dir, `${++n}.db`) });
  const bridge = async (msg: Msg) => {
    if (msg.op === 'capabilities') { fake.log.push(msg); if (native.caps === undefined) throw new Error('unknown op capabilities'); if (native.caps instanceof Error) throw native.caps; return native.caps; }
    if (msg.op === 'deviceVision') { fake.log.push(msg); return native.vision!(msg); }
    return fake.bridge(msg);
  };
  const { dispatch } = await openLocal({ bridge, schemaSql, migrations });
  const f = localFetch(dispatch);
  const status = async () => (await f('/api/v1/vision/status', { headers: { 'x-mahlwerk-request': '1' } })).json() as Promise<any>;
  const meal = (lang = 'de', body: Uint8Array = JPEG) => f(`/api/v1/vision/meal?lang=${lang}`, { method: 'POST', headers: { 'x-mahlwerk-request': '1', 'content-type': 'image/jpeg' }, body });
  const count = (op: string) => fake.log.filter((m) => m.op === op).length;
  return { status, meal, count, log: fake.log, close: () => fake.close() };
}
const CAPS = { ios: '26.0', foundationModels: true, deviceVision: { meal: true, recipe: false, label: false } };

test('capabilities are asked once and cached; the status offers meal only when the device can', async () => {
  const a = await app({ caps: CAPS });
  assert.deepEqual(await a.status(), { enabled: true, configured: true, ready: true, per_hour: 0, kinds: ['meal'], on_device: true });
  await a.status();
  await a.status();
  assert.equal(a.count('capabilities'), 1);
  a.close();
  const b = await app({ caps: { deviceVision: { meal: false, recipe: true, label: true } } });
  assert.equal((await b.status()).ready, false); // recipe/label are not wired up yet
  b.close();
});

test('an older app without the capabilities op (or an odd answer): everything is off, no crash', async () => {
  for (const caps of [undefined, new Error('boom'), {}, { deviceVision: 'yes' }, { deviceVision: { meal: 'true' } }] as any[]) {
    const a = await app({ caps });
    const s = await a.status();
    assert.equal(s.ready, false);
    assert.deepEqual(s.kinds, []);
    assert.equal((await a.meal()).status, 404);
    a.close();
  }
});

test('deviceVision success: the text is checked like a server answer (fences, limits, unknown fields dropped)', async () => {
  const text = 'Here you go:\n```json\n' + JSON.stringify({ items: [
    { name: 'Spaghetti <b>Bolognese</b>', grams: 99999, kcal: 640.123, protein_g: 30, fat_g: -4, carbs_g: 80, confidence: 7, evil: 'x' },
    { name: '', grams: 5 }, { kcal: 1 }, 'nonsense',
    { name: 'Salat', grams: 150 },
  ], note: 'estimates' }) + '\n```';
  const a = await app({ caps: CAPS, vision: () => ({ text }) });
  const r = await a.meal('de');
  assert.equal(r.status, 200);
  const body = (await r.json()) as any;
  assert.equal(body.items.length, 2);
  assert.equal(body.items[0].name, 'Spaghetti Bolognese');
  assert.equal(body.items[0].kcal, 640.1); // rounded
  assert.equal(body.items[0].grams, 5000); // numbers are limited to their range
  assert.equal(body.items[0].fat_g, 0);
  assert.equal(body.items[0].confidence, 1);
  assert.equal(body.items[0].evil, undefined);
  assert.deepEqual(body.items[1], { name: 'Salat', grams: 150, kcal: null, protein_g: null, fat_g: null, carbs_g: null, confidence: null });
  assert.equal(body.note, 'estimates');
  const sent = a.log.find((m) => m.op === 'deviceVision')!;
  assert.equal(sent.kind, 'meal');
  assert.equal(sent.lang, 'de');
  assert.equal(sent.jpeg, sent.jpegB64);
  assert.deepEqual([...Buffer.from(sent.jpeg, 'base64')], [...JPEG]);
  a.close();
});

test('a bare list and an empty list are accepted; broken JSON and nothing usable are an understandable 502', async () => {
  const run = async (text: unknown) => (await (await app({ caps: CAPS, vision: () => ({ text }) })).meal());
  const ok = await run(JSON.stringify([{ name: 'Apfel', grams: 120 }]));
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as any).items[0].name, 'Apfel');
  const empty = await run('{"items": [], "note": null}');
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { items: [], note: null });
  for (const bad of ['', 'sorry, I cannot see a meal', '{"items": [', '{"foo": 1}', '{"items": [{"kcal": 1}]}', undefined, 42, 'x'.repeat(300_000)]) {
    const r = await run(bad);
    assert.equal(r.status, 502, String(bad).slice(0, 30));
    assert.match(((await r.json()) as any).detail, /answer could not be used/);
  }
});

test('unavailable, a failing bridge and a bad request: clear errors, nothing booked', async () => {
  const un = await app({ caps: CAPS, vision: () => ({ unavailable: true, reason: 'modelNotReady' }) });
  const r = await un.meal();
  assert.equal(r.status, 502);
  assert.doesNotMatch(JSON.stringify(await r.json()), /modelNotReady/);
  const rej = await app({ caps: CAPS, vision: () => { throw new Error('GenerationError: guardrail'); } });
  const r2 = await rej.meal();
  assert.equal(r2.status, 502);
  assert.doesNotMatch(JSON.stringify(await r2.json()), /guardrail/);
  const ok = await app({ caps: CAPS, vision: () => ({ text: '{"items":[]}' }) });
  assert.equal((await ok.meal('en', new Uint8Array())).status, 422);
  assert.equal((await ok.meal('en', new Uint8Array([1, 2, 3]))).status, 422); // not a JPEG
  assert.equal(ok.count('deviceVision'), 0);
  assert.equal((await ok.meal('fr')).status, 200);
  assert.equal(ok.log.find((m) => m.op === 'deviceVision')!.lang, 'en'); // an unknown language falls back
});
