<script lang="ts">
  import { untrack } from 'svelte';
  import { api, ApiError } from '../lib/api';
  import { fmt, t } from '../lib/i18n';
  import { ui } from '../lib/store.svelte';
  import { viewOnly } from '../lib/viewOnly.svelte';
  import type { Template } from '../lib/types';
  import Icon from './Icon.svelte';
  import TemplateEditor from './TemplateEditor.svelte';

  // The templates on the recipes page: a tap opens one to change it (or, where nothing can be changed, to look at it). Logging one stays
  // in the add sheet, where the meal is chosen.
  let templates = $state<Template[] | null>(null);
  let error = $state('');
  let open = $state<Template | null>(null);
  let token = 0;

  async function load() {
    const mine = ++token;
    try {
      const list = await api.templates();
      if (mine !== token) return;
      templates = list;
      error = '';
    } catch (err) {
      if (mine === token) error = t('loadFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    }
  }
  $effect(() => { ui.version; untrack(() => { void load(); }); });
</script>

<div class="list">
  {#if error}<p class="note warn">{error}</p>{/if}
  {#if templates?.length === 0}
    <div class="empty"><Icon name="bookmark" size={26} /><p>{t(viewOnly() ? 'voNoTemplates' : 'templateFirst')}</p></div>
  {:else if templates}
    {#if !viewOnly()}<p class="note">{t('tplListHint')}</p>{/if}
    <ul class="rows">
      {#each templates as template (template.id)}
        <li>
          <button class="row-pill" onclick={() => (open = template)}>
            <span class="t"><strong>{template.name}</strong><small>{template.items.map((i) => i.name).join(', ')}</small></span>
            <span class="v">{fmt(Math.round(template.kcal))} kcal</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

{#if open}<TemplateEditor template={open} {templates} onclose={() => (open = null)} />{/if}

<style>
  .list { display: flex; flex-direction: column; gap: 12px; max-width: 640px; }
  .empty { background: var(--paper); border-radius: 28px 28px 28px 8px; padding: 22px 20px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; color: var(--green-text); }
  .empty p { color: var(--quiet); font-size: 14px; line-height: 1.45; }
</style>
