<script lang="ts">
  // Import from Yazio, two ways into the same preview: upload the files of the Yazio export (or a ZIP), or, when an admin switched
  // it on, sign in at Yazio once. Nothing is written before the person confirms the preview; an import is a batch that can be
  // taken back in the "Imported data" card.
  import { onMount } from 'svelte';
  import { api, ApiError } from '../lib/api';
  import { exportName, packFile } from '../lib/gzip';
  import { fmt, t } from '../lib/i18n';
  import { localApi } from '../lib/local';
  import type { YazioArea, YazioPreview, YazioRun, YazioSelect, YazioState } from '../lib/types';
  import PasswordField from './PasswordField.svelte';

  let { onimported }: { onimported: () => void } = $props();

  const LIMIT_MB = 24;
  const MONTHS = [3, 6, 12, 24];
  const DAYS = [3, 7, 14, 30];

  let ystate = $state<YazioState | null>(null);
  let preview = $state<YazioPreview | null>(null);
  let done = $state<YazioPreview | null>(null);
  let step = $state<'idle' | 'uploading' | 'previewing' | 'importing'>('idle');
  let uploadName = $state('');
  let allProducts = $state(false);
  let error = $state('');
  let email = $state('');
  let password = $state('');
  let months = $state(12);
  let mode = $state<'full' | 'refresh'>('full');
  let days = $state(7);
  let formBad = $state(false);
  let loadWeights = $state(true);
  // which parts of the preview are imported; everything unless switched off, and back to everything with every new preview
  const ALL: YazioSelect = { meals: true, weight: true, water: true, activity: true, workouts: true, goal: true };
  let sel = $state<YazioSelect>({ ...ALL });
  const resetSel = () => { sel = { ...ALL }; };
  let starting = $state(false);
  let poll = 0;
  let fileInput: HTMLInputElement | undefined = $state();

  const reason = (err: unknown) => (err instanceof ApiError ? (typeof err.detail === 'string' ? err.detail : String(err.status || err.message)) : 'error');
  const run = $derived<YazioRun | null>(ystate?.login.run ?? null);
  const running = $derived(run?.state === 'running');
  const busy = $derived(step !== 'idle' || running || starting);
  const pct = $derived(run && run.total > 0 ? Math.min(100, Math.round((run.done / run.total) * 100)) : 0);

  async function refresh() {
    try { ystate = await api.yazioState(); } catch { /* the card stays as it is */ }
  }

  async function showPreview() {
    step = 'previewing';
    error = '';
    try {
      preview = await api.yazioPreview(allProducts);
    } catch (err) {
      preview = null;
      error = err instanceof ApiError && err.status === 410 ? t('yzExpired') : t('yzFailed', { reason: reason(err) });
    } finally {
      step = 'idle';
    }
  }

  onMount(() => {
    void (async () => {
      await refresh();
      if (ystate?.stage) void showPreview();
      if (ystate?.login.run?.state === 'running') watch();
    })();
    return () => clearInterval(poll);
  });

  async function choose(files: FileList | null) {
    if (!files || files.length === 0) return;
    error = '';
    done = null;
    resetSel();
    const chosen = [...files].map((file) => ({ file, name: exportName(file.name) }));
    const bad = chosen.find((c) => !c.name);
    if (bad) { error = t('yzBadFile', { name: bad.file.name }); if (fileInput) fileInput.value = ''; return; }
    step = 'uploading';
    preview = null;
    try {
      // a ZIP replaces everything on the server, so it goes first; the single files are collected
      for (const c of chosen.sort((a, b) => Number(b.name === 'export.zip') - Number(a.name === 'export.zip'))) {
        uploadName = c.file.name;
        const body = c.name === 'export.zip' ? c.file : await packFile(c.file);
        if (body.size > LIMIT_MB * 1024 * 1024) { error = t('yzTooBig', { mb: LIMIT_MB }); return; }
        await api.yazioUpload(c.name!, body);
      }
    } catch (err) {
      error = err instanceof ApiError && err.status === 413 ? t('yzTooBig', { mb: LIMIT_MB }) : t('yzFailed', { reason: reason(err) });
      return;
    } finally {
      step = 'idle';
      if (fileInput) fileInput.value = '';
    }
    await showPreview();
  }

  async function confirm() {
    if (!preview || busy) return;
    step = 'importing';
    error = '';
    try {
      // the shown numbers (`pv`) already follow the choice: a part that is switched off has no removals to confirm
      done = await api.yazioConfirm(preview.token, allProducts, pv?.refresh ? { entries: pv.entries_removed, workouts: pv.workouts_removed } : undefined, { ...sel });
      preview = null;
      await refresh();
      onimported();
    } catch (err) {
      error = err instanceof ApiError && (err.status === 410 || err.status === 409) ? t('yzExpired') : t('yzFailed', { reason: reason(err) });
      if (err instanceof ApiError && err.status === 410) preview = null;
    } finally {
      step = 'idle';
    }
  }

  async function discard() {
    clearInterval(poll);
    try { await api.yazioDiscard(); } catch { /* it expires by itself */ }
    preview = null;
    error = '';
    resetSel();
    await refresh();
  }

  async function toggleAll() {
    allProducts = !allProducts;
    if (preview) await showPreview();
  }

  // ---- direct sign-in ----
  function watch() {
    clearInterval(poll);
    poll = window.setInterval(async () => {
      await refresh();
      const r = ystate?.login.run;
      if (r && r.state !== 'running') {
        clearInterval(poll);
        if (r.state === 'done') await showPreview();
      }
    }, 1500);
  }

  async function login(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    if (!email.trim() || !password) { formBad = true; return; }
    formBad = false;
    error = '';
    done = null;
    preview = null;
    resetSel();
    starting = true;
    const sent = { ...(mode === 'refresh' ? { email: email.trim(), password, days } : { email: email.trim(), password, months }), weights: loadWeights };
    password = ''; // gone from this page at once; the server uses it for one request
    try {
      await api.yazioLogin(sent);
      email = '';
      await refresh();
      watch();
    } catch (err) {
      error = t('yzFailed', { reason: reason(err) });
    } finally {
      starting = false;
    }
  }
  // The preview as it counts with the choice: what is switched off counts 0 (the server does not write it, and in a refresh does not touch it).
  const pv = $derived<YazioPreview | null>(preview ? {
    ...preview,
    days: sel.meals ? preview.days : 0,
    entries_total: sel.meals ? preview.entries_total : 0, foods_created: sel.meals ? preview.foods_created : 0,
    entries_updated: sel.meals ? preview.entries_updated : 0, entries_removed: sel.meals ? preview.entries_removed : 0,
    weights: sel.weight ? preview.weights : 0, weights_updated: sel.weight ? preview.weights_updated : 0,
    water: sel.water ? preview.water : 0, water_updated: sel.water ? preview.water_updated : 0,
    activity_days: sel.activity ? preview.activity_days : 0, activity_updated: sel.activity ? preview.activity_updated : 0,
    workouts: sel.workouts ? preview.workouts : 0, workouts_updated: sel.workouts ? preview.workouts_updated : 0, workouts_removed: sel.workouts ? preview.workouts_removed : 0,
    goal_set: sel.goal && preview.goal_set,
  } : null);
  // a part with nothing in it cannot be switched on (a sign-in without weights: weight is off and 0)
  const has = (p: YazioPreview, area: YazioArea) => area === 'weight' ? p.weights + p.weights_kept + p.weights_updated > 0
    : area === 'water' ? p.water + p.water_kept + p.water_updated > 0
      : area === 'activity' ? p.activity_days + p.activity_kept + p.activity_updated > 0
        : area === 'workouts' ? p.workouts + p.workouts_already + p.workouts_updated + p.workouts_removed > 0 : true;
  const on = (p: YazioPreview, area: YazioArea) => sel[area] && has(p, area);
  const changes = (p: YazioPreview) => Number(p.goal_set) + p.entries_total + p.foods_created + p.weights + p.water + p.activity_days + p.workouts
    + p.entries_updated + p.entries_removed + p.workouts_updated + p.workouts_removed + p.weights_updated + p.water_updated + p.activity_updated;
  const runError = $derived(run?.state === 'error' ? t('yzRunFailed', { reason: run.error ?? '' }) : run?.state === 'cancelled' ? t('yzRunCancelled') : '');
</script>

{#snippet take(q: YazioPreview, area: YazioArea, what: string)}
  <label class="check tile" title={has(q, area) ? undefined : t('yzNothingHere')}>
    <input type="checkbox" checked={on(q, area)} disabled={busy || !has(q, area)} aria-label={t('yzTakeOf', { what })} onchange={() => (sel[area] = !sel[area])} />{t('yzTake')}
  </label>
{/snippet}

<section class="icard yz" aria-labelledby="yz-title">
  <h3 id="yz-title" class="micro quiet">{t('yzTitle')}</h3>
  <p class="note">{t('yzText')}</p>
  <!-- where the files come from: Yazio itself does not hand them out; the easier way is the direct sign-in (on a server) -->
  <p class="note">{t('yzSource')} {ystate?.login.available ? t('yzSourceLogin') : localApi() ? t('yzSourceApp') : ''}</p>

  <div class="pick">
    <input bind:this={fileInput} id="yz-files" class="sr-only" type="file" multiple accept=".json,.zip,application/json,application/zip" disabled={busy}
      onchange={(e) => choose(e.currentTarget.files)} />
    <label for="yz-files" class="btn primary" class:off={busy}>{preview ? t('yzChooseAgain') : t('yzChoose')}</label>
    <span class="mono small quiet">days.json · products.json · weight.json · .zip</span>
  </div>
  <div role="status" aria-live="polite">
    {#if step === 'uploading'}<p class="note">{t('yzUploading', { name: uploadName })}</p>{/if}
    {#if step === 'previewing'}<p class="note">{t('yzPreparing')}</p>{/if}
  </div>

  {#if preview && pv}
    {@const p = pv}
    {@const q = preview}
    <div class="pv" aria-labelledby="yz-pv">
      <h4 id="yz-pv" class="micro">{t('yzPreviewTitle')}</h4>
      <dl class="grid">
        <div class="st"><dt>{t('yzDays')}</dt><dd class="display">{fmt(p.days)}</dd></div>
        <div class="st" class:off={!sel.meals}><dt>{p.refresh ? t('yzRefreshNew') : t('yzEntries')}</dt><dd class="display">{fmt(q.entries_total)}</dd>{@render take(q, 'meals', p.refresh ? t('yzRefreshNew') : t('yzEntries'))}</div>
        <div class="st" class:off={!sel.meals}><dt>{t('yzFoods')}</dt><dd class="display">{fmt(q.foods_created)}</dd>{#if p.foods_reused && sel.meals}<small>{t('yzFoodsReused', { n: fmt(p.foods_reused) })}</small>{/if}</div>
        <div class="st" class:off={!on(q, 'weight')}><dt>{t('yzWeights')}</dt><dd class="display">{fmt(q.weights)}</dd>{#if p.weights_kept && sel.weight}<small>{t('yzKept', { n: fmt(p.weights_kept) })}</small>{/if}{@render take(q, 'weight', t('yzWeights'))}</div>
        <div class="st" class:off={!on(q, 'water')}><dt>{t('yzWater')}</dt><dd class="display">{fmt(q.water)}</dd>{#if p.water_kept && sel.water}<small>{t('yzKept', { n: fmt(p.water_kept) })}</small>{/if}{@render take(q, 'water', t('yzWater'))}</div>
        <div class="st" class:off={!on(q, 'activity')}><dt>{t('yzActivity')}</dt><dd class="display">{fmt(q.activity_days)}</dd>{#if p.activity_kept && sel.activity}<small>{t('yzKept', { n: fmt(p.activity_kept) })}</small>{/if}{@render take(q, 'activity', t('yzActivity'))}</div>
        <div class="st" class:off={!on(q, 'workouts')}><dt>{t('yzWorkouts')}</dt><dd class="display">{fmt(q.workouts)}</dd>{@render take(q, 'workouts', t('yzWorkouts'))}</div>
      </dl>
      {#if p.entries_total > 0}<p class="note mono">{t('yzEntriesSplit', { p: fmt(p.entries.product), r: fmt(p.entries.recipe), q: fmt(p.entries.quick) })}</p>{/if}
      {#if p.already_imported && sel.meals}<p class="note">{t('yzAlready', { n: fmt(p.already_imported) })}</p>{/if}
      {#if p.refresh}
        <p class="note">{t('yzRefreshPeriod', { from: p.refresh.first_day, to: p.refresh.last_day, entries: fmt(p.refresh.entries_seen) })}</p>
        <dl class="grid">
          <div class="st" class:off={!sel.meals}><dt>{t('yzRefreshChanged')}</dt><dd class="display">{fmt(p.entries_updated)}</dd></div>
          <div class="st" class:off={!sel.meals}><dt>{t('yzRefreshRemoved')}</dt><dd class="display">{fmt(p.entries_removed)}</dd></div>
        </dl>
        <p class="note mono">{t('yzRefreshWorkouts', { n: fmt(p.workouts), c: fmt(p.workouts_updated), r: fmt(p.workouts_removed) })}</p>
        {#if p.weights_updated + p.water_updated + p.activity_updated > 0}<p class="note mono">{t('yzRefreshValues', { n: fmt(p.weights_updated + p.water_updated + p.activity_updated) })}</p>{/if}
        {#if p.refresh.entries_seen === 0 && p.entries_removed > 0}<p class="note warnbox" role="alert">{t('yzRefreshEmpty', { n: fmt(p.entries_removed) })}</p>{/if}
        {#if p.refresh.workouts_seen === 0 && p.workouts_removed > 0}<p class="note warnbox" role="alert">{t('yzRefreshEmptyWorkouts', { n: fmt(p.workouts_removed) })}</p>{/if}
        <p class="note">{t('yzRefreshUndo')}</p>
      {/if}
      {#if q.goal_set}
        <label class="check"><input type="checkbox" checked={sel.goal} disabled={busy} onchange={() => (sel.goal = !sel.goal)} />{sel.goal ? t('yzGoalTake') : t('yzGoalOff')}</label>
      {:else}
        <p class="note">{t('yzGoalKept')}</p>
      {/if}
      {#if Object.values(sel).some((v) => !v)}<p class="note">{t('yzAreaOffNote')}</p>{/if}
      {#if p.missing_files.length}<p class="note">{t('yzMissing', { files: p.missing_files.join(', ') })}</p>{/if}
      {#if p.skipped.length}
        <details>
          <summary>{t('yzSkipped', { n: fmt(p.skipped.reduce((n: number, s: { count: number }) => n + s.count, 0)) })}</summary>
          <ul>{#each p.skipped as s (s.reason)}<li><span class="mono">{fmt(s.count)}×</span> {s.reason}</li>{/each}</ul>
        </details>
      {/if}
      {#if sel.meals}<label class="check"><input type="checkbox" checked={allProducts} disabled={busy} onchange={toggleAll} />{t('yzAllProducts')}</label>{/if}
      <p class="note">{t('yzPreviewNote')}</p>
      <div class="acts">
        <button type="button" class="btn primary" onclick={confirm} disabled={busy || changes(p) === 0}>
          {step === 'importing' ? t('yzImporting') : t('yzImport')}
        </button>
        <button type="button" class="btn quiet-btn" onclick={discard} disabled={busy}>{t('yzDiscard')}</button>
      </div>
      {#if changes(p) === 0}<p class="note">{t('yzNothing')}</p>{/if}
    </div>
  {/if}

  {#if done}
    <p class="note ok" role="status">{done.refresh
      ? t('yzRefreshDone', { added: fmt(done.entries_total), changed: fmt(done.entries_updated), removed: fmt(done.entries_removed) })
      : t('yzDone', { entries: fmt(done.entries_total), foods: fmt(done.foods_created), weights: fmt(done.weights) })}</p>
  {/if}
  {#if error}<p class="note warn" role="alert">{error}</p>{/if}

  {#if ystate?.login.available}
    <div class="live" role="group" aria-labelledby="yz-live">
      <h4 id="yz-live" class="micro quiet">{t('yzLoginTitle')}</h4>
      <p class="note warnbox">{t('yzLoginWarn')}</p>
      <form onsubmit={login} novalidate autocomplete="off">
        <div class="field">
          <label for="yz-email">{t('yzEmail')}</label>
          <input id="yz-email" name="yazio-account" type="email" inputmode="email" bind:value={email} autocomplete="off" autocapitalize="off" spellcheck="false"
            maxlength="200" disabled={busy} aria-invalid={formBad && !email.trim() ? 'true' : undefined} />
        </div>
        <PasswordField id="yz-pw" name="yazio-secret" label={t('yzPassword')} bind:value={password} invalid={formBad && !password} />
        <div class="field">
          <span id="yz-mode">{t('yzMode')}</span>
          <div class="chips" role="group" aria-labelledby="yz-mode">
            <button type="button" class="chip" class:on={mode === 'full'} aria-pressed={mode === 'full'} onclick={() => (mode = 'full')}>{t('yzModeFull')}</button>
            <button type="button" class="chip" class:on={mode === 'refresh'} aria-pressed={mode === 'refresh'} onclick={() => (mode = 'refresh')}>{t('yzModeRefresh')}</button>
          </div>
          <span id="yz-months">{t('yzPeriod')}</span>
          <div class="chips" role="group" aria-labelledby="yz-months">
            {#if mode === 'full'}
              {#each MONTHS.filter((m) => m <= (ystate?.login.max_months ?? 24)) as m}
                <button type="button" class="chip" class:on={months === m} aria-pressed={months === m} onclick={() => (months = m)}>{t('yzMonthsN', { n: m })}</button>
              {/each}
            {:else}
              {#each DAYS as n}
                <button type="button" class="chip" class:on={days === n} aria-pressed={days === n} onclick={() => (days = n)}>{t('yzDaysN', { n })}</button>
              {/each}
            {/if}
          </div>
          {#if mode === 'refresh'}<p class="note">{t('yzRefreshText')}</p>{/if}
        </div>
        <label class="check"><input type="checkbox" bind:checked={loadWeights} disabled={busy} />{t('yzLoadWeights')}</label>
        {#if !loadWeights}<p class="note">{t('yzLoadWeightsOff')}</p>{/if}
        <div class="acts">
          <button type="submit" class="btn primary" disabled={busy}>{running || starting ? (mode === 'refresh' ? t('yzRefreshing') : t('yzFetching')) : mode === 'refresh' ? t('yzRefresh') : t('yzFetch')}</button>
          {#if running}<button type="button" class="btn quiet-btn" onclick={discard}>{t('yzCancel')}</button>{/if}
        </div>
      </form>
      {#if running && run}
        <div class="prog" role="status" aria-live="polite">
          <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct} aria-label={t(`yzPhase_${run.phase}` as 'yzPhase_days')}><i style="width:{Math.max(pct, 4)}%"></i></div>
          <p class="note">{t(`yzPhase_${run.phase}` as 'yzPhase_days')}{#if run.total > 0} · {t('yzProgress', { done: fmt(run.done), total: fmt(run.total) })}{/if}</p>
        </div>
      {/if}
      {#if runError}<p class="note warn" role="alert">{runError}</p>{/if}
    </div>
  {/if}
</section>

<style>
  .yz { gap: 14px; }
  .pick { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
  .pick label.btn { cursor: pointer; }
  .pick label.btn.off { opacity: 0.55; pointer-events: none; }
  input[type='file']:focus-visible + label { outline: 3px solid var(--focus); outline-offset: 2px; }
  .small { font-size: 11.5px; }
  .pv { background: var(--stone); border-radius: 24px 24px 24px 8px; padding: 16px 16px 14px 18px; display: flex; flex-direction: column; gap: 10px; }
  .pv h4 { color: var(--green-text); }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0; }
  .st { background: var(--paper); border-radius: 18px 18px 18px 6px; padding: 10px 12px; display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .st dt { font-family: var(--f-mono); font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--quiet); }
  .st dd { margin: 0; font-size: 28px; line-height: 1.1; }
  .st.off dd, .st.off dt { opacity: 0.5; }
  .st.off dd { text-decoration: line-through; text-decoration-thickness: 2px; }
  .st .check.tile { min-height: 36px; margin-top: 6px; padding: 0 8px; gap: 6px; font-size: 12.5px; background: var(--stone); min-width: 0; max-width: 100%; overflow: hidden; white-space: nowrap; }
  .st .check.tile input { width: 18px; height: 18px; }
  .st small { font-size: 11.5px; color: var(--quiet); }
  details { font-size: 13px; color: var(--quiet); }
  summary { cursor: pointer; min-height: 32px; display: flex; align-items: center; }
  details ul { margin: 4px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
  .check { background: var(--paper); }
  .acts { display: flex; flex-wrap: wrap; gap: 8px; }
  .note.ok { color: var(--green-text); font-weight: 600; }
  .live { border-top: 1px solid var(--hairline); padding-top: 14px; display: flex; flex-direction: column; gap: 10px; }
  .warnbox { background: var(--stone); border-radius: 16px 16px 16px 6px; padding: 10px 14px; color: var(--text); border-left: 4px solid var(--warn); }
  form { display: flex; flex-direction: column; gap: 12px; }
  .field input[type='email'] { background: var(--stone); }
  label { font-size: 13px; font-weight: 600; }
  .field > label { color: var(--quiet); }
  .check { font-size: 14px; font-weight: 500; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { border-radius: 22px 22px 22px 8px; }
  .prog { display: flex; flex-direction: column; gap: 6px; }
  .bar { height: 10px; border-radius: 5px; background: var(--track); overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: 5px; background: var(--bar); transition: width 300ms; }
  @media (min-width: 560px) { .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
</style>
