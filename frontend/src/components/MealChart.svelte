<script lang="ts">
  import { touch } from '../lib/media.svelte';
  import { diffDays, labelIndexes } from '../lib/insightsRange';
  import { fmt, t } from '../lib/i18n';
  import { sectionLabel, sectionShort } from '../lib/sections';
  import { MEALS, type Granularity, type Meal, type Section } from '../lib/types';

  // Calories of each meal over time: one stacked column per section (kcal per logged day), breakfast at the bottom.
  let { series, gran, colors }: { series: Section[]; gran: Granularity; colors: Record<Meal, string> } = $props();

  let width = $state(320);
  const H = $derived(width > 700 ? 220 : 180);
  const PL = 44, PR = 4, PT = 8, PB = 26;
  const n = $derived(series.length);
  const plotW = $derived(Math.max(80, width - PL - PR));
  const plotH = $derived(H - PT - PB);
  const step = $derived(plotW / Math.max(n, 1));
  const bw = $derived(Math.max(1.2, step - (step >= 5 ? 2 : step >= 2.5 ? 1 : 0)));
  const x0 = (i: number) => PL + step * i + (step - bw) / 2;
  const meals = (s: Section) => (s.logged_days > 0 && s.meals ? s.meals : null);
  const sum = (s: Section) => { const m = meals(s); return m ? MEALS.reduce((a, k) => a + (m[k] ?? 0), 0) : 0; };
  // a round top for the axis: the next 500 (or 250 below 1000) above the largest column
  const top = $derived.by(() => {
    const max = Math.max(0, ...series.map(sum));
    const unit = max <= 1000 ? 250 : 500;
    return Math.max(unit, Math.ceil(max / unit) * unit);
  });
  const y = (v: number) => (plotH * v) / top;
  const grid = $derived([0, top / 2, top]);
  const labels = $derived(labelIndexes(n, width < 500 ? 4 : width < 800 ? 6 : 9));
  const multiYear = $derived(n > 0 && diffDays(series[0].start, series[n - 1].end) > 366);
  const edge = $derived(step < 36);
  const anchor = (i: number) => (labels.length < 2 || !edge ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle');

  // the whole period: sections weighted by their logged days
  const total = $derived.by(() => {
    const w = series.reduce((s, x) => s + (meals(x) ? x.logged_days : 0), 0);
    if (!w) return null;
    return Object.fromEntries(MEALS.map((k) => [k, series.reduce((s, x) => s + (meals(x)?.[k] ?? 0) * (meals(x) ? x.logged_days : 0), 0) / w])) as Record<Meal, number>;
  });
  const kcal = (v: number) => fmt(Math.round(v));
  const listOf = (m: Record<Meal, number | null>) => MEALS.map((k) => `${t(k)} ${kcal(m[k] ?? 0)}`).join(' · ');
  const aria = $derived(total ? t('mealTrendAria', { list: MEALS.map((k) => `${t(k)} ${kcal(total[k])} kcal`).join(', ') }) : t('mealTrendTitle'));

  let sel = $state<number | null>(null);
  $effect(() => { series; sel = null; });
  const readout = $derived.by(() => {
    if (sel == null || !series[sel]) return t(touch.on ? 'chartTapTouch' : 'chartTap');
    const label = sectionLabel(series[sel], gran);
    const m = meals(series[sel]);
    return m ? `${label} · ${listOf(m)} kcal` : t('macroNone', { label });
  });
  function key(e: KeyboardEvent) {
    if (!n) return;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = sel == null ? 0 : sel + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = sel == null ? n - 1 : sel - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next == null) return;
    e.preventDefault();
    sel = Math.max(0, Math.min(n - 1, next));
  }
  const at = (e: PointerEvent) => {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - box.left) / box.width) * n)));
  };
</script>

<div class="wrap" bind:clientWidth={width}>
  <p class="readout mono" aria-live="polite">{readout}</p>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <svg {width} height={H} viewBox="0 0 {width} {H}" role="group" aria-label="{aria}. {t('chartKeys')}" tabindex="0" onkeydown={key} onblur={() => (sel = null)}>
    {#each grid as g}
      <path d="M{PL} {PT + plotH - y(g)}H{width - PR}" stroke="var(--hairline)" stroke-width="1.5" stroke-dasharray={g === 0 ? undefined : '3 4'} />
      <text x={PL - 6} y={PT + plotH - y(g) + 4} text-anchor="end" class="lab">{fmt(g)}</text>
    {/each}
    {#each series as s, i (s.start)}
      {@const m = meals(s)}
      {#if sel === i}<rect x={PL + step * i} y={PT - 2} width={step} height={plotH + 2} fill="var(--text)" opacity="0.1" />{/if}
      {#if m}
        {#each MEALS as k, j (k)}
          {@const below = MEALS.slice(0, j).reduce((a, b) => a + (m[b] ?? 0), 0)}
          {@const h = y(m[k] ?? 0)}
          <!-- a thin seam in the card colour between the meals: dark green and near-black would run together otherwise -->
          {#if h > 0}<rect x={x0(i)} y={PT + plotH - y(below) - h} width={bw} height={h} fill={colors[k]} stroke={bw >= 4 ? 'var(--paper)' : 'none'} stroke-width="1.5" />{/if}
        {/each}
      {:else}
        <circle cx={PL + step * (i + 0.5)} cy={PT + plotH - 3} r="1.6" fill="var(--dim)" />
      {/if}
    {/each}
    {#each labels as i (i)}
      <text x={PL + step * (i + 0.5) + (labels.length < 2 || !edge ? 0 : i === 0 ? -step / 2 + 1 : i === n - 1 ? step / 2 - 1 : 0)} y={H - 7} text-anchor={anchor(i)} class="lab">{sectionShort(series[i], gran, multiYear)}</text>
    {/each}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <rect x={PL} y="0" width={plotW} height={H} fill="transparent" onpointermove={(e) => { if (e.pointerType === 'mouse') sel = at(e); }}
      onpointerdown={(e) => (sel = at(e))} onpointerleave={(e) => { if (e.pointerType === 'mouse') sel = null; }} />
  </svg>
  <ul class="legend">
    {#each MEALS as k}
      <li><span class="sw" style="background:{colors[k]}"></span>{t(k)}{#if total} <b class="mono">{kcal(total[k])}</b>{/if}</li>
    {/each}
  </ul>
  <p class="note">{t('mealTrendNote')}</p>
</div>

<style>
  .wrap { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  svg { display: block; touch-action: pan-y; border-radius: 12px; }
  svg:focus-visible { outline: 3px solid var(--focus-base); outline-offset: 2px; }
  .readout { font-size: 13px; font-weight: 500; min-height: 34px; display: flex; align-items: center; }
  .lab { font-family: var(--f-mono); font-size: 11px; fill: var(--quiet); }
  .legend { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 13px; }
  .legend li { display: inline-flex; align-items: center; gap: 7px; }
  .legend b { font-size: 13px; font-weight: 600; }
  .sw { width: 14px; height: 14px; border-radius: 5px 5px 5px 2px; border: 1px solid color-mix(in srgb, var(--text) 25%, transparent); }
  .note { font-size: 12px; color: var(--quiet); }
</style>
