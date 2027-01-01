<script lang="ts">
  import { t } from '../lib/i18n';
  import { askViewer, viewer } from '../lib/viewOnly.svelte';
  import Icon from './Icon.svelte';

  // The iPad app before there is anything to look at: reading, or what is missing and what to do about it (never an empty diary).
  const at = $derived(viewer()?.state ?? 'loading');
  let busy = $state(false);
  async function again() { busy = true; await askViewer('refresh'); busy = false; }
</script>

<main class="vs">
  {#if at === 'loading'}
    <section class="box" role="status">
      <span class="mark" aria-hidden="true"><Icon name="clock" size={34} stroke={2} /></span>
      <h1 class="display">{t('voLoading')}</h1>
      <p>{t('voLoadingText')}</p>
    </section>
  {:else}
    <section class="box" aria-labelledby="vs-t">
      <span class="mark" aria-hidden="true"><Icon name="folder" size={34} stroke={2} /></span>
      <h1 id="vs-t" class="display">{t(at === 'missing' ? 'voMissing' : at === 'icloud_off' ? 'voIcloud' : 'voBroken')}</h1>
      {#if at === 'missing'}
        <ol>
          <li>{t('voStep1')}</li>
          <li>{t('voStep2')}</li>
          <li>{t('voStep3')}</li>
        </ol>
        <p class="note">{t('voServerHint')}</p>
      {:else}<p>{t(at === 'icloud_off' ? 'voIcloudText' : 'voBrokenText')}</p>{/if}
      <div class="acts">
        <button type="button" class="btn lime" disabled={busy} onclick={again}>{t('voAgain')}</button>
        <button type="button" class="btn" onclick={() => askViewer('choose')}>{t('voOther')}</button>
      </div>
      <p class="note">{t('voNoPhone')}</p>
    </section>
  {/if}
</main>

<style>
  .vs { min-height: 100dvh; padding: calc(24px + var(--safe-t)) 20px calc(24px + var(--safe-b)); display: flex; align-items: center; justify-content: center; }
  .box { max-width: 560px; width: 100%; background: var(--paper); border-radius: 44px 44px 44px 14px; padding: 32px; display: flex; flex-direction: column; align-items: flex-start; gap: 16px; }
  .mark { width: 64px; height: 64px; border-radius: 32px 32px 32px 12px; background: var(--lime); color: var(--on-lime); display: inline-flex; align-items: center; justify-content: center; }
  h1 { margin: 0; font-size: 32px; line-height: 1.05; overflow-wrap: anywhere; }
  ol { margin: 0; padding-left: 22px; display: flex; flex-direction: column; gap: 8px; }
  .acts { display: flex; flex-wrap: wrap; gap: 10px; }
  @media (max-width: 400px) { .box { padding: 22px 18px; } h1 { font-size: 26px; } }
</style>
