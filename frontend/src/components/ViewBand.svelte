<script lang="ts">
  import { onMount } from 'svelte';
  import { lang, t } from '../lib/i18n';
  import { ui } from '../lib/store.svelte';
  import { isStale } from '../lib/viewer';
  import { askViewer, viewer } from '../lib/viewOnly.svelte';

  // The band while nothing can be logged here: what this is, how old the data is (iPad app) and the way on. Like DemoViewBand it takes its
  // height from `--band` on <html>; the height is measured, because the text wraps on a narrow window or with larger text.
  const v = $derived(viewer());
  let now = $state(Date.now());
  let bar: HTMLDivElement;
  let busy = $state(false);

  const asOf = $derived.by(() => {
    if (!v?.as_of) return '';
    const d = new Date(v.as_of);
    const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(d);
    const day = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
    if (day(d) === day(new Date(now))) return t('voAsOfToday', { time });
    return t('voAsOf', { date: new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'numeric' }).format(d), time });
  });
  const stale = $derived(isStale(v?.as_of ?? null, now));

  onMount(() => {
    const root = document.documentElement;
    const measure = () => root.style.setProperty('--band', `${bar.offsetHeight}px`);
    root.classList.add('viewonly');
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    measure();
    const timer = window.setInterval(() => { now = Date.now(); }, 60_000);
    return () => { ro.disconnect(); window.clearInterval(timer); root.classList.remove('viewonly'); root.style.removeProperty('--band'); };
  });
  async function refresh() {
    busy = true;
    await askViewer('refresh');
    now = Date.now();
    busy = false;
  }
</script>

<div class="band" class:stale role="status" bind:this={bar} data-testid="view-band">
  {#if v}
    <span class="msg"><b>{asOf}</b> · {t(stale ? 'voStale' : 'voLogOnPhone')}</span>
    <button type="button" class="act" disabled={busy} onclick={refresh}>{t('voRefresh')}</button>
  {:else if !ui.me?.demo_account?.viewing}
    <span class="msg"><b>{t('voBand')}</b> · {t('voBandText')}</span>
    <a class="act" href="#/profile/look">{t('voChange')}</a>
  {/if}
</div>

<style>
  :global(html.viewonly #app) { padding-top: var(--band); }
  .band {
    position: fixed; z-index: 60; top: 0; left: 0; right: 0; min-height: calc(38px + var(--safe-t)); padding: calc(4px + var(--safe-t)) 14px 4px; box-sizing: border-box;
    display: flex; align-items: center; justify-content: center; gap: 6px 14px; background: var(--deep); color: var(--on-deep); font: 500 13px/1.25 var(--f-body); --focus: var(--lime);
  }
  .band.stale { background: var(--lime); color: var(--on-lime); --focus: #17211c; }
  .msg { min-width: 0; overflow-wrap: anywhere; }
  .act {
    flex: none; min-height: 30px; padding: 0 12px; border-radius: 15px 15px 15px 6px; display: inline-flex; align-items: center; background: var(--lime); color: var(--on-lime);
    font: inherit; font-weight: 700; text-decoration: none; position: relative;
  }
  .act::after { content: ''; position: absolute; inset: -7px -4px; } /* a finger-sized target in a low band */
  .stale .act { background: #17211c; color: #f7f8f5; }
  .act:disabled { opacity: 0.6; }
  @media (max-width: 560px) { .band { justify-content: space-between; } }
</style>
