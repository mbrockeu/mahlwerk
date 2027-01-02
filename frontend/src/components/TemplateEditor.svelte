<script lang="ts">
  import { api, ApiError } from '../lib/api';
  import { fmt, inputNumber, parseNumber, t } from '../lib/i18n';
  import { nameTaken } from '../lib/merge';
  import { entryAmount, isPortionEntry, isPortionFood, PORTION_GRAMS } from '../lib/portion';
  import { changed, toast } from '../lib/store.svelte';
  import { viewOnly } from '../lib/viewOnly.svelte';
  import type { Food, Template, TemplateChange } from '../lib/types';
  import Icon from './Icon.svelte';
  import IngredientPicker from './IngredientPicker.svelte';
  import Sheet from './Sheet.svelte';

  // What is in a template: name, amounts, foods to swap, remove or add. Nothing is logged, and nothing is saved before "Save".
  // An item keeps its own copy of the food (like a diary entry), so one whose food is gone stays and its amount can change.
  // Where nothing can be changed (view only) the same sheet just shows the list.
  let { template, templates, onclose }: { template: Template; templates: Template[] | null; onclose: () => void } = $props();

  /** `id`: the item it was (null: new); `food`: picked in this sitting; `kcal`: per g, ml or portion; `unit` null: counted in portions. */
  interface Line { key: number; id: number | null; food: Food | null; name: string; brand: string | null; unit: 'g' | 'ml' | null; kcal: number | null; amount: string; was: { text: string; amount: number } | null }
  const MAX = 5000;
  let nextKey = 1;
  // the editor is created anew for every template, so reading it once is intended
  // svelte-ignore state_referenced_locally
  let lines = $state<Line[]>(template.items.map((i) => {
    const portion = isPortionEntry(i);
    const scale = portion ? PORTION_GRAMS : 1;
    const text = inputNumber(i.amount / scale);
    return { key: nextKey++, id: i.id, food: null, name: i.name, brand: i.brand, unit: portion ? null : i.unit, kcal: i.kcal == null ? null : (i.kcal / i.amount) * scale, amount: text, was: { text, amount: i.amount } };
  }));
  // svelte-ignore state_referenced_locally
  let name = $state(template.name);
  let picking = $state<'new' | number | null>(null); // the key of the line that gets another food
  let status = $state('');
  let saving = $state(false);
  let confirming = $state(false);
  let nameInput = $state<HTMLInputElement>();

  const scaleOf = (line: Line) => (line.unit === null ? PORTION_GRAMS : 1);
  /** The amount as it is stored (g or ml), null when it cannot be used. An untouched field keeps the exact amount, however it is shown. */
  function amountOf(line: Line): number | null {
    if (line.was && line.amount === line.was.text) return line.was.amount;
    const v = parseNumber(line.amount);
    return v != null && !Number.isNaN(v) && v > 0 && v * scaleOf(line) <= MAX ? v * scaleOf(line) : null;
  }
  const kcalOf = (line: Line) => { const a = amountOf(line); return a == null || line.kcal == null ? null : (a / scaleOf(line)) * line.kcal; };
  const total = $derived(lines.reduce((sum, l) => sum + (kcalOf(l) ?? 0), 0));
  const unitText = (line: Line) => line.unit ?? t('tplPortions');

  function pick(food: Food) {
    const portion = isPortionFood(food);
    const unit = portion ? null : food.unit;
    const copy = {
      food, name: food.name ?? '?', brand: food.brand, unit, was: null,
      kcal: food.per_100.kcal == null ? null : portion ? food.per_100.kcal : food.per_100.kcal / 100,
    };
    const start = portion ? '1' : inputNumber(food.serving_quantity ?? 100);
    const at = lines.findIndex((l) => l.key === picking);
    let key: number;
    if (at >= 0) {
      // another food in the same place keeps the amount, unless one is counted in portions or ml and the other in g
      const old = lines[at];
      key = old.key;
      lines[at] = { ...old, ...copy, amount: old.unit === unit ? old.amount : start };
    } else {
      key = nextKey++;
      lines.push({ key, id: null, ...copy, amount: start });
    }
    picking = null;
    status = '';
    setTimeout(() => {
      const input = document.getElementById(`tamt-${key}`) as HTMLInputElement | null;
      input?.scrollIntoView({ block: 'center' });
      input?.focus();
      input?.select();
    }, 80);
  }
  const remove = (key: number) => { lines = lines.filter((l) => l.key !== key); };

  const reason = (err: unknown) => (err instanceof ApiError && err.status === 409 ? t('tplStale') : t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' }));

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    status = '';
    const title = name.trim();
    if (!title || title.length > 80) { status = t('templateNameBad'); nameInput?.focus(); return; }
    if (!lines.length) { status = t('tplNeedItem'); return; }
    const bad = lines.find((l) => amountOf(l) == null);
    if (bad) { status = t('tplBadAmount', { name: bad.name, max: `${fmt(MAX / scaleOf(bad))} ${unitText(bad)}` }); document.getElementById(`tamt-${bad.key}`)?.focus(); return; }
    const items: TemplateChange[] = lines.map((l) => ({ ...(l.id != null ? { id: l.id } : {}), ...(l.food ? { food_id: l.food.id } : {}), amount: amountOf(l) as number }));
    saving = true;
    try {
      await api.updateTemplate(template.id, { name: title, items });
      changed();
      onclose();
      toast(t('templateSaved', { name: title }));
    } catch (err) {
      status = reason(err);
    } finally {
      saving = false;
    }
  }

  async function removeTemplate() {
    if (!confirming) { confirming = true; return; }
    saving = true;
    try {
      await api.deleteTemplate(template.id);
      changed();
      onclose();
      toast(t('templateDeleted'));
    } catch (err) {
      status = reason(err);
      confirming = false;
    } finally {
      saving = false;
    }
  }
</script>

{#if viewOnly()}
  <Sheet title={template.name} {onclose}>
    <ul class="items">
      {#each template.items as item (item.id)}
        <li class="look">
          <span class="t"><strong>{item.name}</strong>{#if item.brand}<small>{item.brand}</small>{/if}</span>
          <span class="mono v">{entryAmount(item)}<small>{item.kcal == null ? '–' : `${fmt(Math.round(item.kcal))} kcal`}</small></span>
        </li>
      {/each}
    </ul>
    <p class="sum"><span>{t('tplTotal')}</span><strong class="mono">{fmt(Math.round(template.kcal))} kcal</strong></p>
  </Sheet>
{:else}
  <Sheet title={t('tplEdit')} {onclose} tall>
    <form onsubmit={submit}>
      <label class="field"><span>{t('templateName')}</span><input bind:this={nameInput} bind:value={name} maxlength="80" autocomplete="off" /></label>
      {#if nameTaken(name, templates, template.id)}<p class="note" role="status">{t('templateNameTaken')}</p>{/if}

      {#if lines.length === 0}
        <p class="note">{t('tplNeedItem')}</p>
      {:else}
        <ul class="items">
          {#each lines as line (line.key)}
            {@const kcal = kcalOf(line)}
            <li>
              <span class="t"><strong>{line.name}</strong>{#if line.brand}<small>{line.brand}</small>{/if}</span>
              <button type="button" class="round" onclick={() => remove(line.key)} aria-label={t('removeIngredient', { name: line.name })}><Icon name="close" size={18} /></button>
              <span class="row">
                <input id="tamt-{line.key}" class="input" inputmode="decimal" autocomplete="off" bind:value={line.amount}
                  aria-label={t('ingredientAmount', { name: line.name, unit: unitText(line) })} aria-invalid={amountOf(line) == null ? 'true' : undefined} onfocus={(e) => e.currentTarget.select()} />
                <span class="mono unit">{unitText(line)}</span>
                <span class="mono kcal">{kcal == null ? '–' : `${fmt(Math.round(kcal))} kcal`}</span>
                <button type="button" class="swap" aria-label={t('tplSwapAria', { name: line.name })} onclick={() => (picking = line.key)}><Icon name="repeat" size={16} />{t('swapSave')}</button>
              </span>
            </li>
          {/each}
        </ul>
        <p class="sum" aria-live="polite"><span>{t('tplTotal')}</span><strong class="mono">{fmt(Math.round(total))} kcal</strong></p>
      {/if}
      <button type="button" class="btn lime" onclick={() => (picking = 'new')}><Icon name="plus" size={18} stroke={2.4} />{t('tplAdd')}</button>

      <p class="note warn" role="status">{status}</p>
      <button class="btn primary" disabled={saving}>{t('save')}</button>
      <button type="button" class="btn" onclick={onclose}>{t('cancel')}</button>
      <button type="button" class="btn danger" onclick={removeTemplate} disabled={saving}>{confirming ? t('confirmDeleteTemplate') : t('tplDelete')}</button>
      <p class="note">{t('tplHint')}</p>
    </form>
  </Sheet>
  {#if picking !== null}<IngredientPicker title={picking === 'new' ? t('tplAdd') : t('swapTitle')} onpick={pick} onclose={() => (picking = null)} />{/if}
{/if}

<style>
  form { display: flex; flex-direction: column; gap: 12px; }
  .items { display: flex; flex-direction: column; gap: 6px; }
  .items li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px 8px; background: var(--paper); border-radius: 20px; padding: 6px 6px 8px 16px; }
  .items li.look { padding: 10px 16px; min-height: 56px; }
  .t { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
  .t strong { font-size: 15px; font-weight: 600; line-height: 1.25; }
  .t small { font-size: 12px; color: var(--quiet); }
  .v { display: flex; flex-direction: column; align-items: flex-end; font-size: 14px; font-weight: 600; }
  .v small { font-size: 12px; font-weight: 500; color: var(--quiet); }
  .items .round { background: var(--stone); }
  .row { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
  .row .input { width: 84px; min-height: 44px; padding: 0 10px; text-align: right; background: var(--stone); font-family: var(--f-mono); font-weight: 600; font-size: 16px; }
  .row .input[aria-invalid='true'] { border-color: var(--warn); }
  .unit { font-size: 12px; color: var(--quiet); letter-spacing: 0; }
  .kcal { font-size: 13px; font-weight: 600; margin-left: auto; white-space: nowrap; }
  .swap { display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 12px; border-radius: 22px; font-size: 13px; font-weight: 600; color: var(--green-text); }
  .sum { display: flex; justify-content: space-between; gap: 8px; padding: 4px 16px; font-size: 15px; font-weight: 600; }
</style>
