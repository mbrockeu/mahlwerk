<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import CatalogRows from '../components/CatalogRows.svelte';
  import FoodPanel from '../components/FoodPanel.svelte';
  import FoodRow from '../components/FoodRow.svelte';
  import Icon from '../components/Icon.svelte';
  import Sheet from '../components/Sheet.svelte';
  import SearchField from '../components/SearchField.svelte';
  import { api, ApiError } from '../lib/api';
  import { fmt, t } from '../lib/i18n';
  import { wide } from '../lib/media.svelte';
  import { provisionalFood } from '../lib/pending';
  import { viewOnly } from '../lib/viewOnly.svelte';
  import { mealByTime, openAmount, openEditor, ui } from '../lib/store.svelte';
  import type { CatalogItem, Food } from '../lib/types';

  let query = $state('');
  let foods = $state<Food[] | null>(null);
  let error = $state('');
  let timer = 0;
  let token = 0;

  // a search also looks into the local catalogue, like the add sheet: whoever has not logged a food yet finds it here too.
  // Its hits are not stored by looking at them; a tap opens the amount dialog, logging it stores it.
  let searched = $state('');  // the text the lists below belong to
  let catalogItems = $state<CatalogItem[]>([]);
  let catalogRequest: AbortController | null = null;
  async function loadCatalog(text: string, mine: number) {
    catalogRequest?.abort();
    if (viewOnly() || text.length < 2 || (ui.me && ui.me.catalog.products === 0 && ui.me.catalog.bls.products === 0)) { catalogItems = []; return; }
    const request = (catalogRequest = new AbortController());
    const list = await api.catalog(text, 25, request.signal).catch(() => [] as CatalogItem[]); // an extra: no catalogue, no error message
    if (mine === token) catalogItems = list;
  }
  onDestroy(() => { token += 1; catalogRequest?.abort(); clearTimeout(timer); });

  async function load() {
    const mine = ++token;
    const text = query.trim();
    const catalog = loadCatalog(text, mine);
    try {
      // recipes (own and from Cookidoo) have their own page
      const list = await api.foods(text, 200, { exclude: ['recipe', 'cookidoo', 'web'] });
      await catalog;
      if (mine !== token) return;
      foods = list;
      searched = text;
      error = '';
    } catch (err) {
      if (mine === token) error = t('loadFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    }
  }
  $effect(() => { ui.version; untrack(() => { void load(); }); });
  const onInput = () => { clearTimeout(timer); timer = window.setTimeout(load, 200); };
  // wide windows: a click selects (the values show on the right); narrow ones open the editor as before
  let selFood = $state<number | null>(null);
  let sheet = $state<Food | null>(null); // only looking, on a narrow window: the values of a product
  const currentFood = $derived(foods?.find((f) => f.id === selFood) ?? foods?.[0] ?? null);
  const edit = (food: Food) => { if (wide.on) selFood = food.id; else if (viewOnly()) sheet = food; else openEditor({ food }); };
  const log = (food: Food) => openAmount({ food, meal: mealByTime(), day: ui.day });
</script>

<div class="page split">
  <div class="page-head">
    <h1>{t('productsTitle')}</h1>
    {#if !viewOnly()}<button class="btn lime" onclick={() => openEditor({ food: null })} aria-label={t('newProduct')}>
      <Icon name="plus" size={18} stroke={2.6} /><span class="long">{t('newProduct')}</span><span class="short">{t('newShort')}</span>
    </button>{/if}
  </div>

  <div class="cols">
  <div class="list">
    {#if error}<p class="note warn">{error}</p>{/if}
    <SearchField bind:value={query} oninput={onInput} />
    {#if foods}
      {#if !searched}<p class="note">{foods.length ? t('count', { n: fmt(foods.length) }) : t('none')}</p>
      {:else if foods.length}<h2 class="micro quiet">{t('yourProducts')}</h2>
      {:else if !catalogItems.length}<p class="note">{t('noResults')}</p>{/if}
      <ul class="rows search-list">{#each foods as food (food.id)}<FoodRow {food} onpick={edit} selected={wide.on && currentFood?.id === food.id} />{/each}</ul>
      {#if !viewOnly()}<CatalogRows items={catalogItems} onpick={(item) => log(provisionalFood(item))} />{/if}
    {/if}
  </div>
  {#if wide.on}
    <aside class="pane" aria-label={t('detailPick')}>
      {#if currentFood}
        {#key currentFood.id}<FoodPanel food={currentFood} onedit={() => openEditor({ food: currentFood })} onadd={() => log(currentFood)} />{/key}
      {:else}
        <p class="note empty">{t('detailPick')}</p>
      {/if}
    </aside>
  {/if}
  </div>
  <p class="note credit">{t('credit')} <a href="https://world.openfoodfacts.org" rel="noopener">Open Food Facts</a> (ODbL) · {t('creditBls')}</p>
</div>

{#if sheet}
  {@const food = sheet}
  <Sheet title={food.brand || t('navProducts')} label={food.name ?? '?'} tall onclose={() => (sheet = null)}><FoodPanel {food} onadd={() => log(food)} /></Sheet>
{/if}

<style>
  .credit a { color: var(--green-text); }
  .page-head .btn { min-height: 44px; padding: 0 16px; }
  .short { display: none; }
  @media (max-width: 699px), (max-width: 899px) and (max-height: 699px) { .long { display: none; } .short { display: inline; } }
  @media (max-width: 349px) { .short { display: none; } } /* larger text on a phone: the plus alone, else it runs under the menu button */
  .list { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .credit { max-width: 70ch; }
  @media (min-width: 1100px) {
    /* list on the left, the selected product's values on the right (kept in view while the list scrolls) */
    .cols { display: grid; grid-template-columns: minmax(360px, 0.85fr) minmax(0, 1.15fr); gap: 28px; align-items: start; }
    .pane { position: sticky; top: calc(24px + var(--band, 0px)); }
    .empty { padding: 24px; }
  }
  @media (min-width: 1800px) { .cols { grid-template-columns: minmax(420px, 0.7fr) minmax(0, 1.3fr); gap: 36px; } }
</style>
