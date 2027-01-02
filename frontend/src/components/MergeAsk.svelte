<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '../lib/i18n';
  import { amountsDiffer, mergePlan, overlaps, type MergeItem, type MergeMode } from '../lib/merge';
  import { entryAmount } from '../lib/portion';
  import type { Entry, Meal } from '../lib/types';

  // Asked inside the add sheet when a template or combo holds foods that are in the chosen meal already: add only what is missing, take over
  // the amounts, or add everything on top. Books nothing itself.
  let { name, items, entries, meal, busy, error, onpick, onback }:
    { name: string; items: MergeItem[]; entries: Entry[]; meal: Meal; busy: boolean; error: string; onpick: (mode: MergeMode) => void; onback: () => void } = $props();

  const found = $derived(overlaps(items, entries));
  const missing = $derived(mergePlan(items, entries, 'missing').add.map((i) => items[i].name ?? '?'));
  const differ = $derived(amountsDiffer(found));
  const sum = (list: { amount: number }[]) => list.reduce((s, e) => s + e.amount, 0);
  let heading = $state<HTMLElement>();
  onMount(() => heading?.focus());
</script>

<div class="ma" data-testid="merge-ask">
  <h3 bind:this={heading} tabindex="-1">{t('mergeTitle', { meal: t(meal) })}</h3>
  <p class="note">{t('mergeText', { name })}</p>
  <ul>
    {#each found as o}
      <li><strong>{o.item.name ?? '?'}</strong>
        <small>{t('mergeLine', { now: entryAmount({ ...o.item, amount: sum(o.entries) }), then: entryAmount({ ...o.item, amount: o.amount }) })}</small></li>
    {/each}
  </ul>
  {#if error}<p class="note warn" role="alert">{error}</p>{/if}
  {#if missing.length}
    <button type="button" class="btn primary opt" disabled={busy} onclick={() => onpick('missing')}><span>{t('mergeMissing')}</span><small>{t('mergeMissingSub', { names: missing.join(', ') })}</small></button>
  {/if}
  {#if differ}
    <button type="button" class="btn opt" class:primary={!missing.length} disabled={busy} onclick={() => onpick('amounts')}><span>{t('mergeAmounts')}</span><small>{missing.length ? t('mergeAmountsSubMore') : t('mergeAmountsSub')}</small></button>
  {/if}
  {#if !missing.length && !differ}<p class="note">{t('mergeNothing')}</p>{/if}
  <button type="button" class="btn opt" disabled={busy} onclick={() => onpick('all')}><span>{t('mergeAll')}</span><small>{t('mergeAllSub')}</small></button>
  <button type="button" class="btn quiet-btn" disabled={busy} onclick={onback}>{t('back')}</button>
</div>

<style>
  .ma { display: flex; flex-direction: column; gap: 12px; }
  h3 { font-size: 17px; font-weight: 700; }
  h3:focus-visible { outline: 3px solid var(--focus); outline-offset: 3px; border-radius: 6px; }
  ul { display: flex; flex-direction: column; gap: 6px; }
  li { background: var(--paper); border-radius: 20px; padding: 10px 16px; display: flex; flex-direction: column; gap: 2px; overflow-wrap: anywhere; }
  li strong { font-size: 15px; font-weight: 600; line-height: 1.25; }
  li small { font-size: 13px; color: var(--quiet); }
  .opt { flex-direction: column; gap: 2px; height: auto; padding-top: 10px; padding-bottom: 10px; white-space: normal; text-align: center; }
  .opt small { font-size: 12.5px; font-weight: 500; overflow-wrap: anywhere; }
</style>
