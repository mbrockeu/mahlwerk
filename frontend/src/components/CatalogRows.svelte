<script lang="ts">
  import { t } from '../lib/i18n';
  import type { CatalogItem } from '../lib/types';
  import FoodRow from './FoodRow.svelte';

  // The hits of the local catalogue below the stored products: basic foods (BLS) first, then packaged products (search of the add sheet, products page).
  let { items, onpick, busy = false }: { items: CatalogItem[]; onpick: (item: CatalogItem) => void; busy?: boolean } = $props();
  const basics = $derived(items.filter((c) => c.source === 'bls'));
  const packaged = $derived(items.filter((c) => c.source !== 'bls'));
</script>

{#if basics.length}
  <h2 class="micro quiet">{t('basicFoods')}</h2>
  <ul class="rows search-list" aria-busy={busy}>
    {#each basics as item (item.source + item.code)}
      <FoodRow food={item} extra="" {onpick} />
    {/each}
  </ul>
{/if}
{#if packaged.length}
  <h2 class="micro quiet">{t('moreProducts')}</h2>
  <ul class="rows search-list" aria-busy={busy}>
    {#each packaged as item (item.source + item.code)}
      <FoodRow food={item} extra={item.quantity ?? ''} {onpick} />
    {/each}
  </ul>
{/if}
