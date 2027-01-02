// Logging a template or a combo into a meal that already holds some of its foods: what overlaps, what each answer changes, and how to take
// it back. Pure functions; `runMerge` gets the calls it makes, so it runs without a server in the tests.
import type { Entry } from './types';

export interface MergeItem { food_id?: number | null; name: string | null; brand: string | null; amount: number; unit: 'g' | 'ml' }
/** `missing`: only foods the meal does not hold yet; `amounts`: the same, and the foods it holds get the new amount; `all`: everything on top. */
export type MergeMode = 'missing' | 'amounts' | 'all';
/** One food that is on both sides: the entries of the meal and its amount in the template (a food it holds twice: added up). */
export interface Overlap { item: MergeItem; amount: number; entries: Entry[] }
export interface MergePlan { add: number[]; set: { entry: Entry; amount: number }[]; remove: Entry[] }

/** The same food: by its id; an item whose food is gone by name, brand and unit. */
const same = (a: MergeItem, b: MergeItem) => (a.food_id != null && b.food_id != null
  ? a.food_id === b.food_id && a.unit === b.unit
  : a.name === b.name && (a.brand || null) === (b.brand || null) && a.unit === b.unit);

const total = (list: { amount: number }[]) => Math.round(list.reduce((sum, x) => sum + x.amount, 0) * 1000) / 1000;
const held = (o: Overlap) => total(o.entries);

export function overlaps(items: MergeItem[], entries: Entry[]): Overlap[] {
  const out: Overlap[] = [];
  for (const item of items) {
    if (out.some((o) => same(o.item, item))) continue;
    const there = entries.filter((e) => same(item, e));
    if (there.length) out.push({ item, amount: total(items.filter((i) => same(i, item))), entries: there });
  }
  return out;
}

/** Whether "take over the amounts" would change anything in the foods that are there already. */
export const amountsDiffer = (found: Overlap[]) => found.some((o) => held(o) !== o.amount);

export function mergePlan(items: MergeItem[], entries: Entry[], mode: MergeMode): MergePlan {
  if (mode === 'all') return { add: items.map((_, i) => i), set: [], remove: [] };
  const found = overlaps(items, entries);
  const add = items.flatMap((item, i) => (found.some((o) => same(o.item, item)) ? [] : [i]));
  if (mode === 'missing') return { add, set: [], remove: [] };
  const plan: MergePlan = { add, set: [], remove: [] };
  for (const o of found) {
    if (held(o) === o.amount) continue;
    // the first entry carries the amount, further ones of the same food go (so the meal holds what the template says)
    plan.set.push({ entry: o.entries[0], amount: o.amount });
    plan.remove.push(...o.entries.slice(1));
  }
  return plan;
}

export interface MergeCalls {
  /** Books the items at these positions; all or nothing. */
  add: (positions: number[]) => Promise<Entry[]>;
  setAmount: (id: number, amount: number) => Promise<unknown>;
  remove: (id: number) => Promise<unknown>;
  /** Books an entry that was removed again. */
  restore: (entry: Entry) => Promise<unknown>;
}

/** Carries the plan out and returns the way back. When a step fails, the steps before it are taken back and the error is passed on. */
export async function runMerge(plan: MergePlan, calls: MergeCalls): Promise<() => Promise<void>> {
  const back: (() => Promise<unknown>)[] = [];
  const undo = async () => { await Promise.allSettled(back.map((step) => step())); };
  try {
    if (plan.add.length) for (const e of await calls.add(plan.add)) back.push(() => calls.remove(e.id));
    for (const { entry, amount } of plan.set) {
      await calls.setAmount(entry.id, amount);
      back.push(() => calls.setAmount(entry.id, entry.amount));
    }
    for (const entry of plan.remove) {
      await calls.remove(entry.id);
      back.push(() => calls.restore(entry));
    }
  } catch (err) {
    await undo();
    throw err;
  }
  return undo;
}

/** Whether a template of this name exists already (case and outer spaces do not count); `except` is the one being renamed. */
export const nameTaken = (name: string, templates: { id: number; name: string }[] | null, except?: number) => {
  const key = name.trim().toLowerCase();
  return !!key && !!templates?.some((x) => x.id !== except && x.name.trim().toLowerCase() === key);
};
