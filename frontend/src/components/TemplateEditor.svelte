<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { api, ApiError } from '../lib/api';
  import { fmt, lang, t } from '../lib/i18n';
  import { nameTaken } from '../lib/merge';
  import { gramsToPieces, isHalfMultiple, pieceLabel } from '../lib/piece';
  import { entryAmount, isPortionEntry, isPortionFood } from '../lib/portion';
  import { changed, toast, type AmountRequest } from '../lib/store.svelte';
  import { viewOnly } from '../lib/viewOnly.svelte';
  import type { Entry, Food, FoodPiece, Template, TemplateChange } from '../lib/types';
  import AmountSheet from './AmountSheet.svelte';
  import Icon from './Icon.svelte';
  import IngredientPicker from './IngredientPicker.svelte';
  import Sheet from './Sheet.svelte';

  // Amounts are set in the same dialog as in the diary (pieces, portions, spoons, g).
  // What is in a template: name, amounts, foods to swap, remove or add. Nothing is logged, and nothing is saved before "Save".
  // An item keeps its own copy of the food (like a diary entry), so one whose food is gone stays and its amount can change.
  // Where nothing can be changed (view only) the same sheet just shows the list.
  let { template, templates, onclose }: { template: Template; templates: Template[] | null; onclose: () => void } = $props();

  type Values = Record<'kcal' | 'protein' | 'carbs' | 'fat', number | null>;
  /** `id`: the item it was (null: new); `food`: picked in this sitting (null: the item keeps its copy); `amount` in g or ml as stored. */
  interface Line { key: number; id: number | null; food: Food | null; food_id: number | null; name: string; brand: string | null; unit: 'g' | 'ml'; per100: Values; amount: number }
  const values = (from: Values, factor: number): Values => {
    const v = (k: keyof Values) => (from[k] == null ? null : (from[k] as number) * factor);
    return { kcal: v('kcal'), protein: v('protein'), carbs: v('carbs'), fat: v('fat') };
  };
  let nextKey = 1;
  // the editor is created anew for every template, so reading it once is intended
  // svelte-ignore state_referenced_locally
  let lines = $state<Line[]>(template.items.map((i) => ({
    key: nextKey++, id: i.id, food: null, food_id: i.food_id, name: i.name, brand: i.brand, unit: i.unit, per100: values(i, 100 / i.amount), amount: i.amount,
  })));
  // svelte-ignore state_referenced_locally
  let name = $state(template.name);
  let picking = $state<'new' | number | null>(null); // the key of the line that gets another food
  let measuring = $state<AmountRequest | null>(null); // the amount dialog of the diary, here for an item
  let status = $state('');
  let saving = $state(false);
  let confirming = $state(false);
  let nameInput = $state<HTMLInputElement>();

  // what one piece of each food is, so that the list can say "6 × piece"; optional, without it the amount stays in g
  let pieces = $state<Record<number, FoodPiece | null>>({});
  async function loadPiece(id: number | null) {
    if (id == null) return;
    try { pieces[id] = (await api.food(id)).piece ?? null; } catch { /* a food that is gone */ }
  }
  onMount(() => { for (const id of new Set(template.items.map((i) => i.food_id))) void loadPiece(id); });
  function amountText(i: { food_id: number | null; brand: string | null; unit: 'g' | 'ml'; amount: number }) {
    const piece = i.food_id == null || isPortionEntry(i) ? null : pieces[i.food_id];
    if (!piece || !isHalfMultiple(i.amount, piece.grams)) return entryAmount(i);
    return `${t('piecesN', { n: fmt(gramsToPieces(i.amount, piece.grams), 1), label: pieceLabel(piece, lang) })} (${entryAmount(i)})`;
  }

  const kcalOf = (line: Line) => (line.per100.kcal == null ? null : (line.per100.kcal * line.amount) / 100);
  const total = $derived(lines.reduce((sum, l) => sum + (kcalOf(l) ?? 0), 0));
  /** The line as the amount dialog knows it: an entry, only of no day. */
  const asEntry = (l: Line): Entry => ({ id: l.key, food_id: l.food_id, meal: 'lunch', name: l.name, brand: l.brand, amount: l.amount, unit: l.unit, ...values(l.per100, l.amount / 100) });

  function measure(line: Line) {
    measuring = {
      entry: asEntry(line), meal: 'lunch', day: '',
      take: {
        run: (amount) => { const l = lines.find((x) => x.key === line.key); if (l) l.amount = amount; measuring = null; void loadPiece(line.food_id); },
        onclose: () => { measuring = null; void loadPiece(line.food_id); }, // a piece may have been set there
        // one after the other, so that the sheet behind stays out of reach
        onswap: async () => { measuring = null; await tick(); picking = line.key; },
      },
    };
  }
  // a food is picked: its amount next, on top of the search, so that closing leads back to it
  function pick(food: Food) {
    const old = lines.find((l) => l.key === picking);
    const replace = old && asEntry(old);
    measuring = {
      food, meal: 'lunch', day: '', replace,
      // another food keeps the amount, unless one is counted in portions and the other in g (as in the diary)
      amount: replace && isPortionFood(food) === isPortionEntry(replace) ? replace.amount : undefined,
      take: {
        run: (amount, taken = food) => {
          const next = { food: taken, food_id: taken.id, name: taken.name ?? '?', brand: taken.brand, unit: taken.unit, per100: values(taken.per_100, 1), amount };
          if (old) Object.assign(old, next); else lines.push({ key: nextKey++, id: null, ...next });
          measuring = null;
          picking = null;
          status = '';
          void loadPiece(taken.id);
        },
        onclose: () => { measuring = null; },
      },
    };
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
    const items: TemplateChange[] = lines.map((l) => ({ ...(l.id != null ? { id: l.id } : {}), ...(l.food ? { food_id: l.food.id } : {}), amount: l.amount }));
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
          <span class="mono v">{amountText(item)}<small>{item.kcal == null ? '–' : `${fmt(Math.round(item.kcal))} kcal`}</small></span>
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
              <button type="button" class="item" onclick={() => measure(line)} aria-label={t('tplItemAria', { name: line.name, amount: amountText(line), kcal: kcal == null ? '–' : fmt(Math.round(kcal)) })}>
                <span class="t"><strong>{line.name}</strong><small>{[line.brand, amountText(line)].filter(Boolean).join(' · ')}</small></span>
                <span class="mono v">{kcal == null ? '–' : `${fmt(Math.round(kcal))} kcal`}</span>
              </button>
              <button type="button" class="round" onclick={() => remove(line.key)} aria-label={t('removeIngredient', { name: line.name })}><Icon name="close" size={18} /></button>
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
  {#if measuring}{#key measuring}<AmountSheet req={measuring} />{/key}{/if}
{/if}

<style>
  form { display: flex; flex-direction: column; gap: 12px; }
  .items { display: flex; flex-direction: column; gap: 6px; }
  .items li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; background: var(--paper); border-radius: 20px; padding: 4px 6px 4px 4px; }
  .item { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; min-height: 52px; padding: 6px 4px 6px 12px; border-radius: 16px; text-align: left; }
  .items li.look { padding: 10px 16px; min-height: 56px; }
  .t { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
  .t strong { font-size: 15px; font-weight: 600; line-height: 1.25; }
  .t small { font-size: 12px; color: var(--quiet); }
  .v { display: flex; flex-direction: column; align-items: flex-end; font-size: 14px; font-weight: 600; white-space: nowrap; }
  .v small { font-size: 12px; font-weight: 500; color: var(--quiet); }
  .items .round { background: var(--stone); }
  .sum { display: flex; justify-content: space-between; gap: 8px; padding: 4px 16px; font-size: 15px; font-weight: 600; }
</style>
