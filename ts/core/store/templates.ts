// Meal templates, per user (db.py: create_template, get_template, list_templates, update_template, delete_template).
import type { Db, Row } from '../db.ts';
import { toJson } from '../db.ts';
import type { Per100 } from '../nutrition.ts';

export interface TemplateItemRow {
  id: number; template_id: number; food_id: number | null; amount: number; unit: 'g' | 'ml'; name: string; brand: string | null;
  per_100: Per100; extra: Record<string, number>;
}
export interface TemplateRow { id: number; user_id: number; name: string; created_at: number; items: TemplateItemRow[] }

/** What a template or recipe item keeps of a food (the same copy as a diary entry). */
export interface ItemIn {
  food_id: number | null; amount: number; unit: string; name: string; brand: string | null; per_100: Per100; extra?: Record<string, number> | null;
}

export const itemRow = (row: Row): TemplateItemRow => ({ ...row, per_100: JSON.parse(row.per_100), extra: JSON.parse(row.extra || '{}') }) as TemplateItemRow;

async function withItems(db: Db, row: Row): Promise<TemplateRow> {
  const items = await db.all('SELECT * FROM template_item WHERE template_id = ? ORDER BY id', [row.id]);
  return { ...row, items: items.map(itemRow) } as TemplateRow;
}

export async function createTemplate(db: Db, userId: number, name: string, items: ItemIn[]): Promise<number> {
  return db.tx(async (tx) => {
    const id = (await tx.run('INSERT INTO template (user_id, name, created_at) VALUES (?, ?, ?)', [userId, name, Math.floor(Date.now() / 1000)])).lastId;
    for (const item of items) {
      await tx.run('INSERT INTO template_item (template_id, food_id, amount, unit, name, brand, per_100, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id, item.food_id, item.amount, item.unit, item.name, item.brand, toJson(item.per_100), toJson(item.extra || {})]);
    }
    return id;
  });
}

export async function getTemplate(db: Db, userId: number, templateId: number): Promise<TemplateRow | undefined> {
  const row = await db.get('SELECT * FROM template WHERE id = ? AND user_id = ?', [templateId, userId]);
  return row ? withItems(db, row) : undefined;
}

/** The user's templates, most recently created first. */
export async function listTemplates(db: Db, userId: number): Promise<TemplateRow[]> {
  const rows = await db.all('SELECT * FROM template WHERE user_id = ? ORDER BY id DESC', [userId]);
  const items = new Map<number, TemplateItemRow[]>(); // all items in one query, each template's in the order of their id
  for (const it of await db.all('SELECT i.* FROM template_item i JOIN template t ON t.id = i.template_id WHERE t.user_id = ? ORDER BY i.id', [userId])) {
    items.set(it.template_id, [...(items.get(it.template_id) ?? []), itemRow(it)]);
  }
  return rows.map((r) => ({ ...r, items: items.get(r.id) ?? [] }) as TemplateRow);
}

/** One item of a changed template: `id` names an item that stays (without `food` only its amount changes, its copy of the food is kept),
 * without `id` it is a new one. */
export interface ItemChange { id: number | null; amount: number; food: Omit<ItemIn, 'amount'> | null }

/** Change the name, the items or both, all or nothing. `items` is the complete new list: items it does not name are removed. */
export async function updateTemplate(db: Db, userId: number, templateId: number, name: string | null, items: ItemChange[] | null): Promise<boolean> {
  return db.tx(async (tx) => {
    if (!(await tx.get('SELECT 1 FROM template WHERE id = ? AND user_id = ?', [templateId, userId]))) return false;
    if (name !== null) await tx.run('UPDATE template SET name = ? WHERE id = ?', [name, templateId]);
    if (items === null) return true;
    const gone = new Set((await tx.all('SELECT id FROM template_item WHERE template_id = ?', [templateId])).map((r) => r.id as number));
    for (const { id, amount, food } of items) {
      const copy = food && [food.food_id, food.unit, food.name, food.brand, toJson(food.per_100), toJson(food.extra || {})];
      if (id === null) {
        await tx.run('INSERT INTO template_item (template_id, amount, food_id, unit, name, brand, per_100, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [templateId, amount, ...copy!]);
        continue;
      }
      gone.delete(id);
      await tx.run('UPDATE template_item SET amount = ? WHERE id = ? AND template_id = ?', [amount, id, templateId]);
      if (copy) await tx.run('UPDATE template_item SET food_id = ?, unit = ?, name = ?, brand = ?, per_100 = ?, extra = ? WHERE id = ? AND template_id = ?', [...copy, id, templateId]);
    }
    // last, so that a new item never gets the id of one removed here
    for (const id of gone) await tx.run('DELETE FROM template_item WHERE id = ?', [id]);
    return true;
  });
}

export async function deleteTemplate(db: Db, userId: number, templateId: number): Promise<boolean> {
  return db.tx(async (tx) => {
    if (!(await tx.get('SELECT 1 FROM template WHERE id = ? AND user_id = ?', [templateId, userId]))) return false;
    await tx.run('DELETE FROM template_item WHERE template_id = ?', [templateId]);
    await tx.run('DELETE FROM template WHERE id = ?', [templateId]);
    return true;
  });
}
