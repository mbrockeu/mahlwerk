<script lang="ts">
  import { sidePanel, touch } from '../lib/media.svelte';
  import { onMount, tick } from 'svelte';
  import GoalCalc from '../components/GoalCalc.svelte';
  import NameCard from '../components/NameCard.svelte';
  import AccountCard from '../components/AccountCard.svelte';
  import CookidooAccount from '../components/CookidooAccount.svelte';
  import YazioImport from '../components/YazioImport.svelte';
  import DataExport from '../components/DataExport.svelte';
  import DataImport from '../components/DataImport.svelte';
  import TokenCard from '../components/TokenCard.svelte';
  import WebhookCard from '../components/WebhookCard.svelte';
  import Icon from '../components/Icon.svelte';
  import KcalScale from '../components/KcalScale.svelte';
  import NumField from '../components/NumField.svelte';
  import Toggle from '../components/Toggle.svelte';
  import { api, ApiError } from '../lib/api';
  import {
    DEFAULT_ALT_WEEKDAYS, DEFAULT_GLASSES, GLASS_LIMITS, KCAL_LIMITS, MACRO_LIMITS, PRESETS, STEPS_LIMITS, WATER_LIMITS, alignCarbs, clamp, macroGap, macroShares, matchingPreset,
    followKcal, maskToWeekdays, presetMacros, scaleMacros, toggleWeekday, weekdaysToMask,
    type MacroBase, type MacroKey, type PresetId,
  } from '../lib/goals';
  import { MAX_WORKOUTS_WEEK } from '../lib/training';
  import { GOAL_SINCE_START, type DaysGoal, type GoalChange, type ImportBatch, type ImportInfo } from '../lib/types';
  import { fromDay } from '../lib/date';
  import { fmt, fmtDate, lang, langPref, setLangPref, t, type LangPref } from '../lib/i18n';
  import { setThemePref, theme, type ThemePref } from '../lib/theme.svelte';
  import { guard, navigate, profileHref, router, type ProfileSection } from '../lib/router.svelte';
  import { canChoose, setViewOnly, viewer, viewOnly } from '../lib/viewOnly.svelte';
  import { auth, changed, loadMe, resetTour, switchDemo, toast, ui, viewingDemo } from '../lib/store.svelte';

  // altOn (0/1), altDays (a mask, bit 0 = Monday) and the alt* values are the goal "on certain days"; numbers only, so that the draft is compared and kept as one
  interface Draft { kcal: number; protein: number; carbs: number; fat: number; water: number; steps: number; altOn: number; altDays: number; altKcal: number; altProtein: number; altCarbs: number; altFat: number }
  const DEFAULTS: Draft = { kcal: 2000, protein: 100, carbs: 250, fat: 65, water: 2000, steps: 8000, altOn: 0, altDays: weekdaysToMask([...DEFAULT_ALT_WEEKDAYS]), altKcal: 2000, altProtein: 100, altCarbs: 250, altFat: 65 };
  const ALT_KEYS: (keyof Draft)[] = ['altDays', 'altKcal', 'altProtein', 'altCarbs', 'altFat'];

  let draft = $state<Draft>({ ...DEFAULTS });
  let saved = $state<Draft>({ ...DEFAULTS });
  let hasGoal = $state(true);
  let loaded = $state(false);
  let saving = $state(false);
  let error = $state('');
  let fieldError = $state<'' | 'kcal' | MacroKey | 'water' | 'steps' | 'altKcal' | 'altMacro'>('');
  let altNote = $state<'' | 'min' | 'max'>('');
  // the weekday goal got its values (from the server or from the normal goal when it was first switched on): they are not filled in again
  let altFilled = false;
  let calcOpen = $state(false);
  let leaving = $state<string | null>(null);

  const dirty = $derived((Object.keys(draft) as (keyof Draft)[]).some((k) => !(ALT_KEYS.includes(k) && !draft.altOn && !saved.altOn) && draft[k] !== saved[k]));
  const altMacros = $derived({ protein: draft.altProtein, carbs: draft.altCarbs, fat: draft.altFat });
  const altShares = $derived(macroShares(altMacros));
  const altWeekdays = $derived(maskToWeekdays(draft.altDays));
  const showBar = $derived(loaded && (dirty || !hasGoal));
  const macros = $derived({ protein: draft.protein, carbs: draft.carbs, fat: draft.fat });
  const shares = $derived(macroShares(macros));
  const gap = $derived(macroGap(draft.kcal, macros));
  const aligned = $derived(alignCarbs(draft.kcal, macros));
  const preset = $derived(matchingPreset(draft.kcal, macros));
  const glasses = $derived(clamp(Math.round(draft.water / 250), 4, 24));
  const gapTextOf = (g: { total: number; diff: number }) => Math.abs(g.diff) < 5
    ? t('gpMacroSum', { total: fmt(g.total) })
    : t(g.diff < 0 ? 'gpMacroUnder' : 'gpMacroOver', { total: fmt(g.total), diff: fmt(Math.abs(g.diff)) });
  const gapText = $derived(gapTextOf(gap));
  const altGapText = $derived(gapTextOf(macroGap(draft.altKcal, altMacros)));

  const tiles: { key: MacroKey; label: () => string; bg: string; track: string; radius: string }[] = [
    { key: 'protein', label: () => t('protein'), bg: '#ff8a1f', track: '#b85e0c', radius: '28px 28px 8px 28px' },
    { key: 'carbs', label: () => t('carbs'), bg: '#c9f04a', track: '#8fb022', radius: '28px' },
    { key: 'fat', label: () => t('fat'), bg: '#ffb8d6', track: '#d97aa6', radius: '28px 28px 28px 8px' },
  ];
  const presetName = (id: PresetId) => t(id === 'balanced' ? 'gpPresetBalanced' : id === 'protein' ? 'gpPresetProtein' : 'gpPresetLowcarb');

  // ---- appearance: kept on this device ----
  const LANGS: { id: LangPref; label: () => string }[] = [
    { id: 'auto', label: () => t('langAuto') }, { id: 'de', label: () => t('langDe') }, { id: 'en', label: () => t('langEn') },
  ];
  const THEMES: { id: ThemePref; label: () => string }[] = [
    { id: 'auto', label: () => t('themeAuto') }, { id: 'light', label: () => t('themeLight') }, { id: 'dark', label: () => t('themeDark') },
  ];
  /** Goal edits not yet saved would be stuck behind the hidden section: the switch waits for them. */
  function switchLook() {
    if (dirty) { toast(t('gpUnsaved')); return; }
    setViewOnly(!viewOnly());
  }
  const currentLang = langPref();
  const DRAFT_KEY = 'mahlwerk.profile-draft';
  /** The language changes by reloading the page; goal edits not yet saved are carried over so that nothing is lost. */
  function chooseLang(pref: LangPref) {
    if (pref === currentLang) return;
    try { if (dirty) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* the draft is then lost */ }
    guard.block = null;
    setLangPref(pref);
  }
  function restoreDraft() {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      sessionStorage.removeItem(DRAFT_KEY);
      const back = JSON.parse(raw) as Partial<Draft>;
      for (const key of Object.keys(DEFAULTS) as (keyof Draft)[]) if (typeof back[key] === 'number') draft[key] = back[key] as number;
      if (draft.altOn) altFilled = true;
    } catch { /* an unreadable draft is ignored */ }
  }

  // ---- settings (unchanged behaviour, saved at once) ----
  // ---- sections: a sidebar on wide windows, a list of rows with one page per section on narrow ones ----
  const wide = $derived(sidePanel.on);
  let demoDays = $state(30);
  let demoBusy = $state(false);
  let demoConfirm = $state(false);
  let demoError = $state('');
  let playBusy = $state(false);
  let playError = $state('');
  const playful = $derived(ui.me?.settings?.playful !== false);
  const fasting = $derived(ui.me?.settings?.fasting ?? { enabled: false, target_hours: 16 });
  const addToGoal = $derived(ui.me?.settings?.activity?.add_to_goal === true);
  const weekGoal = $derived(ui.me?.settings?.activity?.workouts_week ?? 0);
  let actBusy = $state(false);
  let actError = $state('');
  const FAST_PRESETS = [12, 14, 16, 18, 20];
  let fastBusy = $state(false);
  let fastError = $state('');
  let fastOther = $state('');
  let imports = $state<ImportBatch[]>([]);
  // the "data and import" group only shows when at least one of its cards does
  const showDataGroup = $derived(!viewingDemo() || !!ui.me?.demo.available || imports.length > 0);
  let goalHistory = $state<GoalChange[]>([]);
  const histFrom = (h: GoalChange) => (h.valid_from === GOAL_SINCE_START ? t('gpHistSince')
    : t('gpHistFrom', { date: new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'numeric', year: 'numeric' }).format(fromDay(h.valid_from)) }));
  let importConfirm = $state<number | null>(null);
  let importBusy = $state(false);
  let importError = $state('');
  let importInfo = $state<ImportInfo | null>(null);

  // only looking: the sections that change the diary, the goals or the data are not there; in the iPad app's viewer neither is the account
  const look = $derived(viewOnly());
  const sections = $derived<{ id: ProfileSection; title: string; icon: 'flame' | 'sliders' | 'dumbbell' | 'folder' | 'link' | 'user' | 'info' }[]>([
    ...(look ? [] : [{ id: 'goals' as const, title: t('gpGroupGoals'), icon: 'flame' as const }]),
    { id: 'look', title: t('gpGroupLook'), icon: 'sliders' as const },
    ...(look ? [] : [{ id: 'diary' as const, title: t('gpGroupDiary'), icon: 'dumbbell' as const }]),
    ...(showDataGroup && !look ? [{ id: 'data' as const, title: t('gpGroupData'), icon: 'folder' as const }] : []),
    ...(look ? [] : [{ id: 'connections' as const, title: t('gpGroupConn'), icon: 'link' as const }]),
    ...(viewer() ? [] : [{ id: 'account' as const, title: t('gpGroupAccount'), icon: 'user' as const }]),
    { id: 'about', title: t('gpGroupAbout'), icon: 'info' as const },
  ]);
  /** The open section: from the address; an unknown one falls back to the goals (wide) or the list (narrow). */
  const active = $derived<ProfileSection | null>(sections.find((s) => s.id === router.sub)?.id ?? (wide ? sections[0].id : null));
  const activeTitle = $derived(sections.find((s) => s.id === active)?.title ?? '');
  let heading: HTMLHeadingElement | undefined = $state();
  let shown: ProfileSection | null | undefined;
  // after a switch the section heading takes the focus (and a new page starts at the top)
  $effect(() => {
    const now = active;
    if (shown === undefined) { shown = now; return; }
    if (now === shown) return;
    shown = now;
    void tick().then(() => { window.scrollTo({ top: 0 }); if (now) heading?.focus({ preventScroll: true }); });
  });

  onMount(() => {
    guard.block = (target) => {
      if (!dirty) return false;
      leaving = target;
      return true;
    };
    const beforeUnload = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', beforeUnload);
    void (async () => {
      await loadMe();
      const g = ui.me?.goal;
      hasGoal = !!g;
      const a = g?.days_goal;
      altFilled = !!a;
      const base: Draft = g
        ? { kcal: g.kcal, protein: g.protein, carbs: g.carbs, fat: g.fat, water: g.water_ml ?? DEFAULTS.water, steps: g.steps ?? DEFAULTS.steps,
          altOn: a ? 1 : 0, altDays: a ? weekdaysToMask(a.weekdays) : DEFAULTS.altDays,
          altKcal: a?.kcal ?? g.kcal, altProtein: a?.protein ?? g.protein, altCarbs: a?.carbs ?? g.carbs, altFat: a?.fat ?? g.fat }
        : { ...DEFAULTS };
      draft = { ...base };
      saved = { ...base };
      restoreDraft();
      fastOther = FAST_PRESETS.includes(fasting.target_hours) ? '' : String(fasting.target_hours);
      loaded = true;
      try { imports = await api.imports(); } catch { imports = []; }
      // the import of an own export: only where the server (or the app) has it; the Python server answers 404, the demo view never asks
      if (!viewingDemo() && !import.meta.env.VITE_DEMO && !import.meta.env.VITE_MOCK) {
        try { importInfo = await api.importInfo(); } catch { importInfo = null; }
      }
      try { goalHistory = await api.goalHistory(); } catch { goalHistory = []; }
    })();
    return () => { guard.block = null; window.removeEventListener('beforeunload', beforeUnload); };
  });

  // ---- goals ----
  /** The calorie buttons (also those of the weekday goal): the big and the small step each way. */
  const KCAL_STEPS = [-50, -10, 10, 50];
  // the macros follow the calories in proportion (see followKcal); one base per goal
  let kcalBase: MacroBase | null = null, altKcalBase: MacroBase | null = null;
  const setKcal = (v: number) => {
    const kcal = clamp(Math.round(v), KCAL_LIMITS.min, KCAL_LIMITS.max);
    if (kcal !== draft.kcal) { kcalBase = followKcal(kcalBase, macros, draft.kcal, kcal); Object.assign(draft, kcalBase.out); }
    draft.kcal = kcal;
    fieldError = '';
  };
  const setMacro = (k: MacroKey, v: number) => { draft[k] = clamp(v, MACRO_LIMITS.min, MACRO_LIMITS.max); fieldError = ''; };
  const setSteps = (v: number) => { draft.steps = clamp(Math.round(v), STEPS_LIMITS.min, STEPS_LIMITS.max); fieldError = ''; };
  const setWater = (v: number) => { draft.water = clamp(Math.round(v), WATER_LIMITS.min, WATER_LIMITS.max); fieldError = ''; };
  const setAltKcal = (v: number) => {
    const kcal = clamp(Math.round(v), KCAL_LIMITS.min, KCAL_LIMITS.max);
    if (kcal !== draft.altKcal) {
      altKcalBase = followKcal(altKcalBase, altMacros, draft.altKcal, kcal);
      const m = altKcalBase.out;
      Object.assign(draft, { altProtein: m.protein, altCarbs: m.carbs, altFat: m.fat });
    }
    draft.altKcal = kcal;
    fieldError = '';
  };
  const setAltMacro = (k: MacroKey, v: number) => {
    const key = k === 'protein' ? 'altProtein' : k === 'carbs' ? 'altCarbs' : 'altFat';
    draft[key] = clamp(v, MACRO_LIMITS.min, MACRO_LIMITS.max);
    fieldError = '';
  };
  /** The switch: the first time the alternative goal starts as the normal one (kcal as it is, the macros scaled to it). */
  function toggleAlt() {
    altNote = '';
    if (draft.altOn) { draft.altOn = 0; return; }
    if (!altFilled) {
      const m = scaleMacros({ kcal: draft.kcal, ...macros }, draft.kcal);
      Object.assign(draft, { altKcal: draft.kcal, altProtein: m.protein, altCarbs: m.carbs, altFat: m.fat, altDays: weekdaysToMask([...DEFAULT_ALT_WEEKDAYS]) });
      altFilled = true;
    }
    draft.altOn = 1;
  }
  /** One to six weekdays: the last one cannot be taken away and the seventh not added (for all days the normal goal is the goal). */
  function pickDay(w: number) {
    const next = maskToWeekdays(toggleWeekday(draft.altDays, w));
    if (next.length < 1) { altNote = 'min'; return; }
    if (next.length > 6) { altNote = 'max'; return; }
    altNote = '';
    draft.altDays = weekdaysToMask(next);
  }
  const dayShort = (w: number) => new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(new Date(2025, 0, 5 + w, 12)).replace('.', '').slice(0, 2); // 2025-01-06 is a Monday
  const dayLong = (w: number) => new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(new Date(2025, 0, 5 + w, 12));
  const daysText = (g: DaysGoal) => g.weekdays.map(dayShort).join(' · ');
  const applyPreset = (id: PresetId) => { Object.assign(draft, presetMacros(draft.kcal, id)); fieldError = ''; };
  function useSuggestion(kcal: number) {
    const was = matchingPreset(draft.kcal, macros);
    setKcal(kcal);
    if (was) applyPreset(was);
    calcOpen = false;
    toast(t('gpTaken', { n: fmt(draft.kcal) }));
  }
  const discard = () => { draft = { ...saved }; fieldError = ''; error = ''; leaving = null; };

  async function save() {
    saving = true;
    error = '';
    try {
      const days_goal: DaysGoal | null = draft.altOn
        ? { weekdays: altWeekdays, kcal: draft.altKcal, protein: draft.altProtein, carbs: draft.altCarbs, fat: draft.altFat } : null;
      const goal = await api.setGoal({ kcal: draft.kcal, protein: draft.protein, carbs: draft.carbs, fat: draft.fat, water_ml: draft.water, steps: draft.steps, days_goal });
      if (ui.me) ui.me.goal = goal;
      saved = { ...draft };
      hasGoal = true;
      changed();
      toast(t('goalSaved'));
      navigate('today');
    } catch (err) {
      error = t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      saving = false;
    }
  }

  function leaveNow() {
    const target = leaving;
    guard.block = null;
    leaving = null;
    if (target) location.hash = target; else navigate('today');
  }

  // ---- settings ----
  async function replayTour() {
    await resetTour();
    navigate('today');
  }

  async function togglePlayful() {
    if (!ui.me || playBusy) return;
    playBusy = true;
    playError = '';
    try {
      ui.me.settings = await api.setSettings({ playful: !playful });
      changed();
    } catch (err) {
      playError = t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      playBusy = false;
    }
  }

  // the glass sizes of the water card: saved on their own, as soon as one is changed, added or removed
  const glassList = $derived(ui.me?.settings?.water_glasses ?? [...DEFAULT_GLASSES]);
  let glassBusy = $state(false);
  let glassError = $state('');
  async function saveGlasses(next: number[]) {
    if (!ui.me || glassBusy) return;
    if (new Set(next).size !== next.length) { glassError = t('gpGlassBad', { min: GLASS_LIMITS.min, max: GLASS_LIMITS.max }); return; }
    glassBusy = true;
    glassError = '';
    try {
      ui.me.settings = await api.setSettings({ water_glasses: next });
      changed();
    } catch (err) {
      glassError = t('gpGlassFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      glassBusy = false;
    }
  }
  const setGlass = (i: number, v: number) => saveGlasses(glassList.map((g, j) => (j === i ? v : g)));
  const removeGlass = (i: number) => saveGlasses(glassList.filter((_, j) => j !== i));
  const addGlass = () => saveGlasses([...glassList, [250, 300, 400, 200, 500, 350, 150, 100].find((v) => !glassList.includes(v)) ?? GLASS_LIMITS.max]);

  // drinks of the diary count towards the water card (default on)
  const drinksOn = $derived(ui.me?.settings?.water_drinks !== false);
  let drinksBusy = $state(false);
  let drinksError = $state('');
  async function toggleDrinks() {
    if (!ui.me || drinksBusy) return;
    drinksBusy = true;
    drinksError = '';
    try {
      ui.me.settings = await api.setSettings({ water_drinks: !drinksOn });
      changed();
    } catch (err) {
      drinksError = t('gpDrinksFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      drinksBusy = false;
    }
  }

  const suggestOn = $derived(ui.me?.settings?.suggestions !== false);
  let sugBusy = $state(false);
  let sugError = $state('');
  async function toggleSuggestions() {
    if (!ui.me || sugBusy) return;
    sugBusy = true;
    sugError = '';
    try {
      ui.me.settings = await api.setSettings({ suggestions: !suggestOn });
      changed();
    } catch (err) {
      sugError = t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      sugBusy = false;
    }
  }

  async function toggleAddToGoal() {
    if (!ui.me || actBusy) return;
    actBusy = true;
    actError = '';
    try {
      ui.me.settings = await api.setSettings({ activity: { add_to_goal: !addToGoal } });
      changed();
    } catch (err) {
      actError = t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      actBusy = false;
    }
  }

  async function setWeekGoal(n: number) {
    if (!ui.me || actBusy || n < 0 || n > MAX_WORKOUTS_WEEK) return;
    actBusy = true;
    actError = '';
    try {
      ui.me.settings = await api.setSettings({ activity: { workouts_week: n } });
      changed();
    } catch (err) {
      actError = t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      actBusy = false;
    }
  }

  async function setFasting(patch: { enabled?: boolean; target_hours?: number }) {
    if (!ui.me || fastBusy) return;
    fastBusy = true;
    fastError = '';
    try {
      ui.me.settings = await api.setSettings({ fasting: patch });
      if (patch.target_hours != null) fastOther = FAST_PRESETS.includes(patch.target_hours) ? '' : String(patch.target_hours);
    } catch (err) {
      fastError = t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      fastBusy = false;
    }
  }
  function commitOther() {
    const raw = fastOther.trim().replace(',', '.');
    if (raw === '') { fastOther = FAST_PRESETS.includes(fasting.target_hours) ? '' : String(fasting.target_hours); return; }
    const v = /^\d*\.?\d+$/.test(raw) ? Number(raw) : NaN;
    if (Number.isNaN(v) || v < 8 || v > 72) { fastError = t('fastTargetBad'); return; }
    if (v !== fasting.target_hours) void setFasting({ target_hours: v });
  }

  async function refresh() {
    await loadMe();
    changed();
  }

  async function removeImport(id: number) {
    if (importConfirm !== id) { importConfirm = id; return; }
    importBusy = true;
    importError = '';
    try {
      const r = await api.deleteImport(id);
      importConfirm = null;
      imports = await api.imports();
      await refresh();
      toast(t('importRemoved', { entries: r.entries }));
    } catch (err) {
      importError = t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      importBusy = false;
    }
  }

  async function createDemo() {
    demoBusy = true;
    demoError = '';
    try {
      const r = await api.createDemo(demoDays);
      await refresh();
      toast(r.entries + r.weights + (r.activity ?? 0) > 0 ? t('demoCreated', { entries: r.entries }) : t('demoCreatedNothing'));
    } catch (err) {
      demoError = t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      demoBusy = false;
    }
  }

  async function removeDemo() {
    if (!demoConfirm) { demoConfirm = true; return; }
    demoBusy = true;
    demoError = '';
    try {
      const r = await api.deleteDemo();
      demoConfirm = false;
      await refresh();
      toast(t('demoRemoved', { entries: r.entries }));
    } catch (err) {
      demoError = t('saveFailed', { reason: err instanceof ApiError ? err.status || err.message : 'error' });
    } finally {
      demoBusy = false;
    }
  }
</script>

<div class="page wide gp">
  <div class="page-head">
    <h1>{t('gpTitle')}</h1>
  </div>

  {#if loaded}
    <div class="shell">
      {#if wide || !active}
        <aside class="side">
          {#if !viewingDemo() && !viewer()}<NameCard />{/if}
          <nav class="secnav" aria-label={t('gpSections')}>
            <ul class="menu">
              {#each sections as s (s.id)}
                <li>
                  <a href={profileHref(s.id)} class="mi" class:on={active === s.id} aria-current={active === s.id ? 'page' : undefined}>
                    <span class="mic"><Icon name={s.icon} size={20} /></span><span class="mt">{s.title}</span><span class="chev"><Icon name="right" size={20} /></span>
                  </a>
                </li>
              {/each}
            </ul>
          </nav>
        </aside>
      {/if}
      {#if active}
      <section class="pane" aria-labelledby="gp-sec">
        {#if !wide}<a class="backlink" href="#/profile"><Icon name="left" size={20} />{t('gpBackList')}</a>{/if}
        <h2 id="gp-sec" class="gt sec" tabindex="-1" bind:this={heading}>{activeTitle}</h2>
      {#if active === 'goals'}
      <div class="goals">
        <!-- calorie goal: the green block -->
        <section class="hero on-dark" aria-label={t('gpKcalLabel')}>
          <span class="micro lab">{t('gpKcalLabel')}</span>
          <div class="bigrow">
            <NumField class="big display" value={draft.kcal} min={KCAL_LIMITS.min} max={KCAL_LIMITS.max} label={t('gpKcalAria')}
              onset={setKcal} onbad={() => (fieldError = 'kcal')} />
            <span class="mono unit">{t('gpKcalUnit')}</span>
          </div>
          {#if fieldError === 'kcal'}<p class="err" role="alert">{t('goalBad')}</p>{/if}
          <KcalScale value={draft.kcal} onset={setKcal} />
          <div class="steps">
            {#each KCAL_STEPS as n (n)}
              <button type="button" class="step" class:minus={n < 0} class:plus={n > 0} onclick={() => setKcal(draft.kcal + n)}
                aria-label={n < 0 ? t('gpMinusAria', { n: -n }) : t('gpPlusAria', { n })}>{n < 0 ? t('gpMinus', { n: -n }) : t('gpPlus', { n })}</button>
            {/each}
          </div>
          <p class="hint">{t(touch.on ? 'gpScaleHintTouch' : 'gpScaleHint')}</p>
          <p class="hint">{t('gpFromToday')}</p>
        </section>

        <!-- macros -->
        <section class="macros" aria-labelledby="gp-macros">
          <h3 id="gp-macros" class="sr-only">{t('gpMacros')}</h3>
          <div class="tiles">
            {#each tiles as tile}
              <div class="tile" style="background:{tile.bg}; border-radius:{tile.radius}; --track:{tile.track}">
                <span class="tl">{tile.label()}</span>
                <div class="gr display">
                  <NumField value={draft[tile.key]} min={MACRO_LIMITS.min} max={MACRO_LIMITS.max} digits={1}
                    label={t('gpGrams', { name: tile.label() })} onset={(v) => setMacro(tile.key, v)} onbad={() => (fieldError = tile.key)} />
                  <span class="mono unit">g</span>
                </div>
                <span class="mono pct">{t('gpShare', { n: shares[tile.key] })}</span>
                <div class="pm">
                  <button type="button" onclick={() => setMacro(tile.key, draft[tile.key] - 5)} aria-label={t('gpGramsLess', { name: tile.label() })}>−</button>
                  <button type="button" onclick={() => setMacro(tile.key, draft[tile.key] + 5)} aria-label={t('gpGramsMore', { name: tile.label() })}>+</button>
                </div>
              </div>
            {/each}
          </div>
          {#if fieldError === 'protein' || fieldError === 'carbs' || fieldError === 'fat'}<p class="note warn" role="alert">{t('goalBad')}</p>{/if}
          <div class="split" role="img" aria-label={t('gpMacroBarAria', { p: shares.protein, c: shares.carbs, f: shares.fat })}>
            <i style="flex:{Math.max(shares.protein, 0.0001)}; background:#ff8a1f"></i>
            <i style="flex:{Math.max(shares.carbs, 0.0001)}; background:#c9f04a"></i>
            <i style="flex:{Math.max(shares.fat, 0.0001)}; background:#ffb8d6"></i>
          </div>
          <p class="sum" aria-live="polite">{gapText}</p>
          {#if gap.rel > 0.1}
            <div class="align">
              <p>{aligned != null ? t('gpAlignHint', { g: fmt(aligned) }) : t('gpAlignNone')}</p>
              {#if aligned != null}<button type="button" class="btn" onclick={() => setMacro('carbs', aligned)}>{t('gpAlign')}</button>{/if}
            </div>
          {/if}
        </section>

        <!-- presets -->
        <section class="presets" aria-labelledby="gp-presets">
          <h3 id="gp-presets" class="micro quiet">{t('gpPresets')}</h3>
          <div class="chips">
            {#each PRESETS as p}
              <button type="button" class="chip pre" class:on={preset === p.id} aria-pressed={preset === p.id} onclick={() => applyPreset(p.id)}>
                {presetName(p.id)}<span class="mono">{p.shares.join(' · ')}</span>
              </button>
            {/each}
          </div>
          <p class="note">{t('gpPresetNote')}</p>
        </section>

        <!-- a different goal on chosen weekdays -->
        <section class="water alt" aria-labelledby="gp-alt">
          <Toggle checked={!!draft.altOn} label={t('gpAltTitle')} sub={draft.altOn ? t('playOn') : t('playOff')} onchange={toggleAlt} />
          <p id="gp-alt" class="sr-only">{t('gpAltTitle')}</p>
          {#if draft.altOn}
            <div class="adays" role="group" aria-label={t('gpAltDaysAria')}>
              {#each [1, 2, 3, 4, 5, 6, 7] as w (w)}
                <button type="button" class="chip dchip" class:on={altWeekdays.includes(w)} aria-pressed={altWeekdays.includes(w)} aria-label={dayLong(w)} onclick={() => pickDay(w)}>{dayShort(w)}</button>
              {/each}
            </div>
            {#if altNote}<p class="note warn" role="alert">{t(altNote === 'min' ? 'gpAltDaysMin' : 'gpAltDaysMax')}</p>{/if}
            <div class="top">
              <span class="micro lab">{t('gpAltKcalLabel')}</span>
              <span class="amt">
                <NumField class="wv hit" value={draft.altKcal} min={KCAL_LIMITS.min} max={KCAL_LIMITS.max} label={t('gpAltKcalAria')}
                  onset={setAltKcal} onbad={() => (fieldError = 'altKcal')} /> {t('gpAltKcalUnit')}
              </span>
            </div>
            {#if fieldError === 'altKcal'}<p class="note warn" role="alert">{t('goalBad')}</p>{/if}
            <div class="btns four">
              {#each KCAL_STEPS as n (n)}
                <button type="button" class={n < 0 ? 'minus' : 'add'} onclick={() => setAltKcal(draft.altKcal + n)}
                  aria-label={t(n < 0 ? 'gpAltMinusAria' : 'gpAltPlusAria', { n: Math.abs(n) })}>{n < 0 ? t('gpMinus', { n: -n }) : t('gpPlus', { n })}</button>
              {/each}
            </div>
            <div class="tiles">
              {#each tiles as tile}
                <div class="tile" style="background:{tile.bg}; border-radius:{tile.radius}; --track:{tile.track}">
                  <span class="tl">{tile.label()}</span>
                  <div class="gr display">
                    <NumField value={altMacros[tile.key]} min={MACRO_LIMITS.min} max={MACRO_LIMITS.max} digits={1}
                      label={t('gpAltGrams', { name: tile.label() })} onset={(v) => setAltMacro(tile.key, v)} onbad={() => (fieldError = 'altMacro')} />
                    <span class="mono unit">g</span>
                  </div>
                  <span class="mono pct">{t('gpShare', { n: altShares[tile.key] })}</span>
                  <div class="pm">
                    <button type="button" onclick={() => setAltMacro(tile.key, altMacros[tile.key] - 5)} aria-label={t('gpAltGramsLess', { name: tile.label() })}>−</button>
                    <button type="button" onclick={() => setAltMacro(tile.key, altMacros[tile.key] + 5)} aria-label={t('gpAltGramsMore', { name: tile.label() })}>+</button>
                  </div>
                </div>
              {/each}
            </div>
            {#if fieldError === 'altMacro'}<p class="note warn" role="alert">{t('goalBad')}</p>{/if}
            <p class="sum" aria-live="polite">{altGapText}</p>
          {/if}
          <p class="note">{t('gpAltText')}</p>
        </section>

        <!-- water -->
        <section class="water" aria-labelledby="gp-water">
          <div class="top">
            <span id="gp-water" class="micro lab"><Icon name="drop" size={14} stroke={2.4} />{t('waterTitle')}</span>
            <span class="amt">
              <NumField class="wv hit" value={draft.water} min={WATER_LIMITS.min} max={WATER_LIMITS.max} label={t('gpWaterAria')} grouping={false}
                onset={setWater} onbad={() => (fieldError = 'water')} /> ml
            </span>
          </div>
          <div class="glasses" role="img" aria-label={t('gpWaterGlasses', { ml: fmt(draft.water), n: glasses })}>
            {#each Array.from({ length: glasses }) as _}<span class="g"><i></i></span>{/each}
          </div>
          {#if fieldError === 'water'}<p class="note warn" role="alert">{t('waterBad')}</p>{/if}
          <div class="btns">
            <button type="button" class="minus" onclick={() => setWater(draft.water - 250)} aria-label={t('waterTakeBackAria', { n: 250 })}>{t('waterTakeBack', { n: 250 })}</button>
            <button type="button" class="add" onclick={() => setWater(draft.water + 250)} aria-label={t('waterAddAria', { n: 250 })}>{t('waterAdd', { n: 250 })}</button>
          </div>
          <div class="gl" role="group" aria-labelledby="gp-glasses">
            <span id="gp-glasses" class="micro lab">{t('gpGlassesTitle')}</span>
            <div class="chips">
              {#each glassList as g, i (i)}
                <span class="gchip">
                  <NumField class="gv hit" value={g} min={GLASS_LIMITS.min} max={GLASS_LIMITS.max} label={t('gpGlassAria', { n: g })} grouping={false}
                    onset={(v) => setGlass(i, v)} onbad={() => (glassError = t('gpGlassBad', { min: GLASS_LIMITS.min, max: GLASS_LIMITS.max }))} /> ml
                  {#if glassList.length > 1}
                    <button type="button" class="gx" disabled={glassBusy} onclick={() => removeGlass(i)} aria-label={t('gpGlassRemove', { n: g })}>×</button>
                  {/if}
                </span>
              {/each}
              {#if glassList.length < GLASS_LIMITS.count}
                <button type="button" class="chip" disabled={glassBusy} onclick={addGlass}>{t('gpGlassAdd')}</button>
              {/if}
            </div>
            {#if glassError}<p class="note warn" role="alert">{glassError}</p>{:else}<p class="note">{t('gpGlassesNote', { n: GLASS_LIMITS.count })}</p>{/if}
          </div>
          <div class="gl">
            <Toggle checked={drinksOn} label={t('gpDrinksTitle')} sub={drinksOn ? t('playOn') : t('playOff')} disabled={drinksBusy} onchange={toggleDrinks} />
            {#if drinksError}<p class="note warn" role="alert">{drinksError}</p>{:else}<p class="note">{t('gpDrinksText')}</p>{/if}
          </div>
        </section>

        <!-- steps -->
        <section class="water steps" aria-labelledby="gp-steps">
          <div class="top">
            <span id="gp-steps" class="micro lab"><Icon name="steps" size={15} stroke={2.4} />{t('gpStepsTitle')}</span>
            <span class="amt">
              <NumField class="wv hit" value={draft.steps} min={STEPS_LIMITS.min} max={STEPS_LIMITS.max} label={t('gpStepsAria')}
                onset={setSteps} onbad={() => (fieldError = 'steps')} /> {t('gpStepsUnit')}
            </span>
          </div>
          {#if fieldError === 'steps'}<p class="note warn" role="alert">{t('gpStepsBad')}</p>{/if}
          <div class="btns">
            <button type="button" class="minus" onclick={() => setSteps(draft.steps - STEPS_LIMITS.step)} aria-label={t('gpStepsLess')}>− {STEPS_LIMITS.step}</button>
            <button type="button" class="add" onclick={() => setSteps(draft.steps + STEPS_LIMITS.step)} aria-label={t('gpStepsMore')}>+ {STEPS_LIMITS.step}</button>
          </div>
        </section>

        {#if goalHistory.length}
          <!-- goal history: newest first, each goal from its day on -->
          <section class="card hist" aria-labelledby="gp-hist">
            <h3 id="gp-hist" class="micro quiet">{t('gpHistTitle')}</h3>
            <ul>
              {#each goalHistory as h, i (h.valid_from)}
                <li aria-label={t('gpHistAria', { from: histFrom(h), kcal: fmt(h.kcal), p: fmt(h.protein), c: fmt(h.carbs), f: fmt(h.fat) }) + (h.days_goal ? `. ${t('gpHistAltAria', { days: h.days_goal.weekdays.map(dayLong).join(', '), kcal: fmt(h.days_goal.kcal) })}` : '')}>
                  <span class="when">{histFrom(h)}{#if i === 0 && goalHistory.length > 1}<small class="now">{t('gpHistNow')}</small>{/if}</span>
                  <span class="mono kc">{fmt(h.kcal)} kcal</span>
                  <span class="mono mac" aria-hidden="true">{fmt(h.protein)} · {fmt(h.carbs)} · {fmt(h.fat)} g</span>
                  {#if h.days_goal}<span class="mono alt">{t('gpHistAlt', { days: daysText(h.days_goal), kcal: fmt(h.days_goal.kcal) })}</span>{/if}
                </li>
              {/each}
            </ul>
          </section>
        {/if}

        <button type="button" class="calc-open" onclick={() => (calcOpen = true)}>
          <span><strong>{t('gpCalcOpen')}</strong><small>Mifflin-St Jeor</small></span>
          <Icon name="right" size={22} />
        </button>
        {#if error}<p class="note warn" role="alert">{error}</p>{/if}
      </div>
      {/if}
      {#if active !== 'goals'}
      <div class="settings">
        {#if active === 'look'}
        <div class="sgroup">
          <section class="card" aria-labelledby="look-title">
            <h3 id="look-title" class="micro quiet">{t('displayTitle')}</h3>
            <div class="field">
              <span id="look-lang">{t('langLabel')}</span>
              <div class="chips" role="group" aria-labelledby="look-lang">
                {#each LANGS as l}
                  <button type="button" class="chip" class:on={currentLang === l.id} aria-pressed={currentLang === l.id}
                    lang={l.id === 'auto' ? undefined : l.id} onclick={() => chooseLang(l.id)}>{l.label()}</button>
                {/each}
              </div>
            </div>
            <div class="field">
              <span id="look-theme">{t('themeLabel')}</span>
              <div class="chips" role="group" aria-labelledby="look-theme">
                {#each THEMES as m}
                  <button type="button" class="chip" class:on={theme.pref === m.id} aria-pressed={theme.pref === m.id}
                    onclick={() => setThemePref(m.id)}>{m.label()}</button>
                {/each}
              </div>
            </div>
            <p class="note">{t('displayNote')}</p>
          </section>
          {#if canChoose()}
            <section class="card" aria-labelledby="vo-title">
              <h3 id="vo-title" class="micro quiet">{t('voTitle')}</h3>
              <Toggle checked={viewOnly()} label={t('voSwitch')} sub={viewOnly() ? t('playOn') : t('playOff')} onchange={switchLook} />
              <p class="note">{t('voSwitchText')}</p>
            </section>
          {/if}
          {#if !viewer()}
          <section class="card" aria-labelledby="play-title">
            <h3 id="play-title" class="micro quiet">{t('playTitle')}</h3>
            <Toggle checked={playful} label={t('playTitle')} sub={playful ? t('playOn') : t('playOff')} disabled={playBusy} onchange={togglePlayful} />
            <p class="note">{t('playText')}</p>
            {#if playError}<p class="note warn" role="alert">{playError}</p>{/if}
            {#if playful}<a class="row-pill link" href="#/badges"><span class="t"><strong>{t('badgesLink')}</strong></span><span class="v">→</span></a>{/if}
          </section>
          <section class="card" aria-labelledby="sug-title">
            <h3 id="sug-title" class="micro quiet">{t('sgSettingTitle')}</h3>
            <Toggle checked={suggestOn} label={t('sgSettingTitle')} sub={suggestOn ? t('playOn') : t('playOff')} disabled={sugBusy} onchange={toggleSuggestions} />
            <p class="note">{t('sgSettingText')}</p>
            {#if sugError}<p class="note warn" role="alert">{sugError}</p>{/if}
          </section>
          {/if}
          {#if !look}
          <section class="card" aria-labelledby="tour-title">
            <h3 id="tour-title" class="micro quiet">{t('tourReplayTitle')}</h3>
            <button type="button" class="row-pill link" onclick={replayTour}>
              <span class="t"><strong>{t('tourReplay')}</strong><small>{t('tourReplayText')}</small></span><span class="v">→</span>
            </button>
          </section>
          {/if}
        </div>
        {/if}
        {#if active === 'diary'}
        <div class="sgroup">
          <section class="card" aria-labelledby="act-title">
            <h3 id="act-title" class="micro quiet">{t('actTitle')}</h3>
            <Toggle checked={addToGoal} label={t('actSettingTitle')} sub={addToGoal ? t('playOn') : t('playOff')} disabled={actBusy} onchange={toggleAddToGoal} />
            <p class="note">{t('actSettingText')}</p>
            <div class="tg" role="group" aria-labelledby="tg-title">
              <span id="tg-title" class="micro lab">{t('trainGoalTitle')}</span>
              <div class="tgb">
                <button type="button" class="tgs" onclick={() => setWeekGoal(weekGoal - 1)} disabled={actBusy || weekGoal <= 0} aria-label={t('trainGoalLess')}>−</button>
                <output class="tgv mono" aria-label={t('trainGoalAria')}>{weekGoal ? t('trainGoalValue', { n: weekGoal }) : t('trainGoalOff')}</output>
                <button type="button" class="tgs" onclick={() => setWeekGoal(weekGoal + 1)} disabled={actBusy || weekGoal >= MAX_WORKOUTS_WEEK} aria-label={t('trainGoalMore')}>+</button>
              </div>
              <p class="note">{t('trainGoalText')}</p>
            </div>
            {#if actError}<p class="note warn" role="alert">{actError}</p>{/if}
          </section>
          <section class="card" aria-labelledby="fast-title">
            <h3 id="fast-title" class="micro quiet">{t('fastSettingsTitle')}</h3>
            <Toggle checked={fasting.enabled} label={t('fastSettingsTitle')} sub={fasting.enabled ? t('playOn') : t('playOff')} disabled={fastBusy} onchange={() => setFasting({ enabled: !fasting.enabled })} />
            <p class="note">{t('fastSettingsHint')}</p>
            {#if fasting.enabled}
              <div class="field">
                <span id="fast-target">{t('fastTarget')}</span>
                <div class="chips" role="group" aria-labelledby="fast-target">
                  {#each FAST_PRESETS as h}
                    <button type="button" class="chip" class:on={fasting.target_hours === h} aria-pressed={fasting.target_hours === h}
                      disabled={fastBusy} onclick={() => setFasting({ target_hours: h })}>{h} h</button>
                  {/each}
                  <input class="other" inputmode="decimal" placeholder={t('fastTargetOther')} aria-label={t('fastTargetOther')} bind:value={fastOther}
                    onchange={commitOther} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitOther(); } }} autocomplete="off" />
                </div>
              </div>
            {/if}
            <p class="note">{t('fastNote')}</p>
            {#if fastError}<p class="note warn" role="alert">{fastError}</p>{/if}
          </section>
        </div>
        {/if}
        {#if active === 'data'}
        <div class="sgroup">
          {#if !viewingDemo()}<YazioImport onimported={async () => { try { imports = await api.imports(); } catch { /* keep the list */ } await refresh(); }} />{/if}
          {#if imports.length > 0}
            <section class="card" aria-labelledby="import-title">
              <h3 id="import-title" class="micro quiet">{t('importTitle')}</h3>
              <p class="note">{t('importText')}</p>
              {#each imports as batch (batch.id)}
                <div class="batch">
                  <p class="note">
                    <strong>{t('importYazio')}</strong> · {fmtDate(batch.created_at)}<br />
                    {t('importCounts', { entries: fmt(batch.counts.entries), days: fmt(batch.counts.days), foods: fmt(batch.counts.foods), weights: fmt(batch.counts.weights) })}
                    {#if batch.counts.activity_days || batch.counts.workouts}<br />{t('importActivity', { days: fmt(batch.counts.activity_days ?? 0), workouts: fmt(batch.counts.workouts ?? 0) })}{/if}
                  </p>
                  <div class="chips">
                    <button class="btn danger" disabled={importBusy} onclick={() => removeImport(batch.id)}>{importConfirm === batch.id ? t('importConfirm') : t('importRemove')}</button>
                    {#if importConfirm === batch.id}
                      <button class="btn quiet-btn" disabled={importBusy} onclick={() => (importConfirm = null)}>{t('cancel')}</button>
                    {/if}
                  </div>
                </div>
              {/each}
              {#if importError}<p class="note warn" role="alert">{importError}</p>{/if}
            </section>
          {/if}
          {#if !viewingDemo() && !import.meta.env.VITE_DEMO}<DataExport />{/if}
          {#if !viewingDemo() && importInfo?.available}<DataImport maxBytes={importInfo.max_bytes} onimported={async () => { try { imports = await api.imports(); } catch { /* keep the list */ } await refresh(); }} />{/if}
          {#if ui.me?.demo.available}
            <section class="card" aria-labelledby="demo-title">
              <h3 id="demo-title" class="micro quiet">{t('demoTitle')}</h3>
              <p class="note">{t('demoText')}</p>
              {#if ui.me?.is_admin}<p class="note">{t('demoDataHint')}</p>{/if}
              <div class="field">
                <span id="demo-days">{t('demoDays')}</span>
                <div class="chips" role="group" aria-labelledby="demo-days">
                  {#each [14, 30, 90] as n}
                    <button type="button" class="chip" class:on={demoDays === n} aria-pressed={demoDays === n}
                      onclick={() => (demoDays = n)}>{t('demoDaysN', { n })}</button>
                  {/each}
                </div>
              </div>
              <div class="chips"><button class="btn" disabled={demoBusy} onclick={createDemo}>{t('demoCreate')}</button></div>
              {#if ui.me.demo.entries > 0 || ui.me.demo.weights > 0 || ui.me.demo.water > 0 || (ui.me.demo.activity ?? 0) > 0}
                <p class="note">{t('demoPresent', { entries: ui.me.demo.entries, weights: ui.me.demo.weights })}</p>
                <div class="chips">
                  <button class="btn danger" disabled={demoBusy} onclick={removeDemo}>{demoConfirm ? t('demoConfirm') : t('demoRemove')}</button>
                  {#if demoConfirm}
                    <button class="btn quiet-btn" disabled={demoBusy} onclick={() => (demoConfirm = false)}>{t('cancel')}</button>
                  {/if}
                </div>
              {/if}
              {#if demoError}<p class="note warn" role="alert">{demoError}</p>{/if}
            </section>
          {/if}
        </div>
        {/if}
        {#if active === 'connections'}
        <div class="sgroup">
          <section class="card" aria-labelledby="con-title" data-testid="connections">
            <h3 id="con-title" class="micro quiet">{t('conTitle')}</h3>
            <p class="note">{t('conText')}</p>
            {#if ui.me?.features?.cookidoo}
              <div class="conn" role="group" aria-labelledby="con-ck">
                <h4 id="con-ck" class="ct">{t('ckaTitleOwn')}</h4>
                <p class="note">{t('ckaTextOwn')}</p>
                <CookidooAccount scope="own" id="me-ck" />
              </div>
            {:else}
              <p class="note">{t('ckaNeedsConnector')}</p>
            {/if}
          </section>
          {#if ui.me?.features?.access_tokens !== false}<TokenCard />{/if}
          {#if ui.me?.features?.webhooks !== false}<WebhookCard />{/if}
        </div>
        {/if}
        {#if active === 'account'}
        <div class="sgroup">
          {#if auth.mode === 'local' || auth.mode === 'oidc'}<AccountCard />{/if}
          {#if ui.me?.demo_account?.can_switch}
            <section class="card" aria-labelledby="dacct-title">
              <h3 id="dacct-title" class="micro quiet">{t('demoAcctTitle')}</h3>
              <p class="note">{t('demoAcctText')}</p>
              <div class="chips"><button class="btn" type="button" onclick={() => switchDemo(true)}>{t('demoAcctSwitch')}</button></div>
            </section>
          {/if}
          {#if ui.me?.is_admin}
            <section class="card" aria-labelledby="admin-title">
              <h3 id="admin-title" class="micro quiet">{t('admTitle')}</h3>
              <p class="note">{t('admCardText')}</p>
              <a class="row-pill link" href="#/admin"><span class="t"><strong>{t('admOpen')}</strong></span><span class="v">→</span></a>
            </section>
          {/if}
          <section class="card">
            <p class="note">{t('goalHint')}</p>
          </section>
        </div>
        {/if}
        {#if active === 'about'}
        <div class="sgroup">
          <section class="card" aria-labelledby="cat-title">
            <h3 id="cat-title" class="micro quiet">{t('gpCatalog')}</h3>
            <p class="stand">
              {#if ui.me && ui.me.catalog.products > 0 && ui.me.catalog.updated_at}
                {t('catalogInfo', { n: fmt(ui.me.catalog.products), date: fmtDate(ui.me.catalog.updated_at) })}
              {:else}
                {t('catalogNone')}
              {/if}
            </p>
            <p class="stand">
              {#if ui.me && ui.me.catalog.bls.products > 0 && ui.me.catalog.bls.updated_at}
                {t('catalogBls', { n: fmt(ui.me.catalog.bls.products), date: fmtDate(ui.me.catalog.bls.updated_at) })}
              {:else}
                {t('catalogBlsNone')}
              {/if}
            </p>
            <p class="note credit">{t('credit')} <a href="https://world.openfoodfacts.org" rel="noopener">Open Food Facts</a> (ODbL) · {t('creditBls')}</p>
          </section>
          <section class="card" aria-labelledby="legal-title">
            <h3 id="legal-title" class="micro quiet">{t('gpLegal')}</h3>
            <p class="stand"><a href={lang === 'de' ? 'https://mbrockeu.github.io/mahlwerk/de/datenschutz.html' : 'https://mbrockeu.github.io/mahlwerk/privacy.html'} target="_blank" rel="noopener">{t('privacyLink')}</a></p>
            <p class="stand"><a href="https://github.com/mbrockeu/mahlwerk" target="_blank" rel="noopener">{t('sourceLink')}</a></p>
          </section>
        </div>
        {/if}
      </div>
      {/if}
      </section>
      {/if}
    </div>

    {#if showBar}
      <div class="bar on-dark" role="region" aria-label={t('gpUnsaved')}>
        {#if leaving}
          <span class="msg" role="alert">{t('gpLeaveAsk')}</span>
          <div class="acts">
            <button type="button" class="b ghost" onclick={() => (leaving = null)}>{t('gpStay')}</button>
            <button type="button" class="b" onclick={leaveNow}>{t('gpLeave')}</button>
          </div>
        {:else}
          <span class="msg micro">{dirty ? t('gpUnsaved') : t('setGoal')}</span>
          <div class="acts">
            {#if dirty}<button type="button" class="b ghost" onclick={discard} disabled={saving}>{t('gpDiscard')}</button>{/if}
            <button type="button" class="b lime" onclick={save} disabled={saving}>{t('save')}</button>
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</div>

{#if calcOpen}<GoalCalc onclose={() => (calcOpen = false)} onuse={useSuggestion} />{/if}

<style>
  .shell { display: flex; flex-direction: column; gap: 12px; }
  .side { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .pane { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .goals, .settings { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .gt.sec { font-size: 28px; margin: 0; }
  /* focus lands here after a switch (screen readers start reading at the section); no ring, the heading is not a control */
  .gt.sec:focus, .gt.sec:focus-visible { outline: none; }
  .mic { display: inline-flex; flex: none; opacity: 0.75; }
  .mt { flex: 1; min-width: 0; }
  .chev { display: inline-flex; flex: none; }
  .menu { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .mi { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 56px; padding: 0 16px 0 20px; border-radius: 28px 28px 28px 8px; background: var(--paper); color: var(--text); font-weight: 600; font-size: 16px; text-decoration: none; }
  .mi:active { transform: scale(0.99); }
  .mi.on { background: var(--lime); color: var(--on-lime); }
  .sgroup { display: flex; flex-direction: column; gap: 8px; }
  .gt { font-family: var(--f-display); font-weight: 800; font-size: 20px; letter-spacing: -0.02em; margin-top: 4px; }
  .micro.lab { display: inline-flex; align-items: center; gap: 6px; }

  /* hero */
  .hero { background: var(--green); color: #fff; border-radius: 44px 44px 44px 14px; padding: 22px 22px 20px; display: flex; flex-direction: column; gap: 10px; --focus: var(--lime); }
  .hero .lab { color: var(--lime); }
  .bigrow { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  .bigrow :global(.big) { font-size: 76px; line-height: 1; border-bottom: 3px dotted var(--green-tick); padding-bottom: 2px; border-radius: 0; }
  @media (max-width: 299px) { .bigrow :global(.big) { font-size: 52px; } }
  .bigrow :global(.big:focus-visible) { border-bottom-color: var(--lime); outline-offset: 6px; }
  .unit { font-size: 14px; font-weight: 500; color: var(--on-deep); }
  .err { color: #ffd9b0; font-size: 13px; }
  .steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .step { min-height: 52px; padding: 0 2px; border-radius: 26px 26px 26px 10px; font-family: var(--f-mono); font-weight: 600; font-size: 16px; white-space: nowrap; }
  @media (max-width: 299px) { .steps { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .step.minus { background: var(--green-deep); color: #fff; border: 2px solid var(--green-tick); }
  .step.plus { background: var(--lime); color: var(--on-lime); }
  .step:active { transform: scale(0.97); }
  .hint { font-size: 12.5px; color: var(--on-deep); opacity: 0.88; }

  /* macro tiles */
  .macros { display: flex; flex-direction: column; gap: 12px; }
  .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .tile { color: var(--on-tile); padding: 12px 10px 12px 14px; display: flex; flex-direction: column; gap: 4px; min-width: 0; --focus: var(--on-tile); }
  @media (max-width: 299px) { .tiles { grid-template-columns: minmax(0, 1fr); } .tl, .pct { white-space: normal; overflow-wrap: anywhere; } }
  .tl { font-size: 12px; font-weight: 600; white-space: nowrap; letter-spacing: -0.01em; }
  .gr { display: flex; align-items: baseline; gap: 2px; font-size: 32px; line-height: 1.1; min-width: 0; }
  .gr :global(input) { font-size: 32px; border-bottom: 2px dotted var(--track); border-radius: 0; }
  .tile .unit { font-size: 12px; color: var(--on-tile); }
  .pct { font-size: 12px; font-weight: 600; }
  .pm { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; padding-right: 4px; }
  .pm button { min-height: 44px; border-radius: 14px 14px 14px 6px; background: rgba(23, 19, 15, 0.14); color: var(--on-tile); font-size: 22px; font-weight: 600; line-height: 1; }
  .pm button:active { background: rgba(23, 19, 15, 0.26); }
  .split { display: flex; gap: 3px; height: 22px; }
  .split i { display: block; min-width: 3px; border-radius: 8px 8px 8px 3px; transition: flex 200ms; }
  .sum { font-size: 14px; color: var(--text); font-weight: 500; }
  .align { background: var(--paper); border-radius: 20px 20px 20px 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
  .align p { font-size: 13.5px; color: var(--quiet); }
  .align .btn { min-height: 44px; }

  /* presets */
  .presets { background: var(--paper); border-radius: 28px 28px 28px 8px; padding: 16px 16px 14px 18px; display: flex; flex-direction: column; gap: 10px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .pre { flex-direction: column; align-items: flex-start; gap: 0; padding: 6px 16px; justify-content: center; border-radius: 22px 22px 22px 8px; }
  .pre .mono { font-size: 11px; font-weight: 500; letter-spacing: 0.04em; opacity: 0.85; }
  .chip { border-radius: 22px 22px 22px 8px; }

  /* water (the water row's look) */
  .water { background: var(--paper); border-radius: 28px 28px 28px 8px; padding: 14px 14px 14px 18px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  .water .top { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  .water .lab { color: var(--quiet); }
  .amt { font-family: var(--f-mono); font-size: 14px; font-weight: 600; color: var(--quiet); }
  .amt :global(.wv) { font-size: 20px; color: var(--text); border-bottom: 2px dotted var(--hairline); border-radius: 0; text-align: right; }
  .glasses { display: flex; gap: 4px; height: 30px; padding-right: 4px; }
  .g { flex: 1 1 0; min-width: 0; display: flex; align-items: flex-end; background: var(--stone); border-radius: 7px 7px 7px 3px; overflow: hidden; }
  .g i { display: block; width: 100%; height: 100%; background: var(--green-tick); }
  .btns { display: flex; gap: 8px; }
  .btns button { min-height: 44px; border-radius: 22px 22px 22px 8px; font-weight: 600; font-size: 14px; white-space: nowrap; --focus: var(--focus-base); }
  @media (max-width: 299px) { .btns { flex-wrap: wrap; } .btns button { white-space: normal; padding-left: 10px; padding-right: 10px; } }
  .btns .add { flex: 1; background: var(--deep); color: var(--on-deep); }
  /* the weekday goal: four calorie buttons side by side, as wide as they are */
  .btns.four { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .btns.four button { padding: 0 2px; white-space: nowrap; font-family: var(--f-mono); font-size: 14px; }
  @media (max-width: 299px) { .btns.four { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .alt .adays { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
  .alt .dchip { min-height: 44px; padding: 0 2px; justify-content: center; font-weight: 600; }
  @media (max-width: 299px) { .alt .adays { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  .btns .minus { padding: 0 18px; border: 2px solid var(--hairline); font-family: var(--f-mono); font-size: 13px; }
  .btns button:active { transform: scale(0.97); }
  .tg { display: flex; flex-direction: column; gap: 8px; padding-top: 10px; border-top: 2px solid var(--hairline); }
  .tg .lab { color: var(--quiet); }
  .tgb { display: flex; align-items: center; gap: 8px; }
  .tgs { width: 44px; height: 44px; border-radius: 22px 22px 22px 8px; border: 2px solid var(--hairline); font-size: 20px; font-weight: 600; line-height: 1; --focus: var(--focus-base); }
  .tgs:active { transform: scale(0.97); }
  .tgs[disabled] { opacity: 0.45; }
  @media (max-width: 299px) { .tgb { flex-wrap: wrap; justify-content: center; } }
  .tgv { min-width: 8em; text-align: center; font-size: 16px; font-weight: 600; }
  .gl { display: flex; flex-direction: column; gap: 8px; padding-top: 10px; border-top: 2px solid var(--hairline); }
  .gl .lab { color: var(--quiet); }
  .gchip { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 4px 0 16px; border-radius: 22px 22px 22px 8px; background: var(--stone); font-family: var(--f-mono); font-size: 14px; font-weight: 600; color: var(--quiet); }
  .gchip :global(.gv) { font-size: 18px; color: var(--text); text-align: right; min-width: 2.2em; }
  .gx { width: 44px; height: 44px; border-radius: 22px; font-size: 20px; line-height: 1; color: var(--quiet); }
  .gl button[disabled] { opacity: 0.55; }

  .calc-open { width: 100%; min-height: 64px; border-radius: 20px 20px 20px 8px; background: var(--deep); color: var(--on-deep); padding: 8px 18px; display: flex; align-items: center; justify-content: space-between; gap: 12px; text-align: left; --focus: var(--lime); }
  .calc-open span { display: flex; flex-direction: column; }
  .calc-open strong { font-size: 16px; font-weight: 600; }
  .calc-open small { font-family: var(--f-mono); font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.8; }

  /* save bar */
  .bar { position: sticky; z-index: 15; bottom: calc(var(--nav-h) + 30px + var(--safe-b)); background: var(--deep); color: var(--on-deep); border-radius: 20px 20px 20px 8px; padding: 8px 8px 8px 18px; display: flex; align-items: center; justify-content: space-between; gap: 10px; box-shadow: 0 8px 24px rgba(23, 33, 28, 0.28); --focus: var(--lime); }
  .bar .msg { font-size: 14px; font-weight: 600; min-width: 0; }
  .bar .msg.micro { font-size: 11px; font-weight: 500; }
  .bar .acts { display: flex; gap: 6px; flex-shrink: 0; }
  .b { min-height: 44px; padding: 0 16px; border-radius: 16px 16px 16px 6px; background: var(--on-deep); color: var(--on-lime); font-weight: 700; font-size: 14px; }
  .b.lime { background: var(--lime); }
  .b.ghost { background: transparent; color: var(--on-deep); box-shadow: inset 0 0 0 2px var(--deep-line); }
  .b[disabled] { opacity: 0.55; }

  /* settings cards */
  .card { background: var(--paper); border-radius: 28px 28px 28px 8px; padding: 18px 16px 18px 18px; display: flex; flex-direction: column; gap: 12px; }
  .card .note { padding-right: 2px; }
  .hist ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .hist li { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; padding: 8px 0; border-top: 1px solid var(--hairline); }
  .hist li:first-child { border-top: 0; padding-top: 0; }
  .hist .when { font-weight: 600; display: inline-flex; align-items: center; gap: 8px; }
  .hist .now { font-size: 11px; font-weight: 600; padding: 1px 8px; border-radius: 99px; background: var(--track); color: var(--text); }
  .hist .kc { text-align: right; font-weight: 600; }
  .hist .mac { grid-column: 1 / -1; font-size: 12.5px; color: var(--quiet); }
  .hist .alt { grid-column: 1 / -1; font-size: 12.5px; color: var(--quiet); }
  .conn { display: flex; flex-direction: column; gap: 10px; }
  .ct { font-family: var(--f-display); font-weight: 800; font-size: 20px; letter-spacing: -0.02em; margin: 0; }
  .batch { display: flex; flex-direction: column; gap: 10px; }
  .link { text-decoration: none; color: var(--text); background: var(--stone); }
  .stand { font-size: 14px; }
  /* the links that stand alone on a line: a finger-sized target (they sat 18 px high right above each other) */
  .stand > a:only-child { display: inline-block; padding: 12px 0; margin: -6px 0; }
  .other { width: 92px; min-height: 44px; padding: 0 14px; border-radius: 22px 22px 22px 8px; background: var(--paper); border: 2px solid var(--hairline); font-size: 16px; }
  .other:focus-visible { outline-offset: 0; border-color: var(--green-text); }
  .card .btn { min-height: 44px; }

  @media (min-width: 900px) {
    .gp { max-width: 1120px; }
    .shell { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 28px; align-items: start; }
    .side { position: sticky; top: 16px; gap: 14px; }
    .side :global(.who) { padding: 16px 16px 16px 14px; gap: 14px; }
    .side :global(.av) { width: 56px; height: 56px; font-size: 26px; }
    .side :global(.nm) { font-size: 26px; }
    .mi { min-height: 48px; padding: 0 12px 0 18px; font-size: 15px; border-radius: 24px 24px 24px 8px; }
    .mi .chev { opacity: 0.5; }
    .mi:hover:not(.on) { background: var(--stone); }
    .pane, .goals, .settings { gap: 14px; }
    /* the sidebar already shows which section is open: the title stays for screen readers and as the focus target, but takes no room, so both columns start level */
    .pane { position: relative; }
    .gt.sec { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .hero { padding: 28px 30px 24px; }
    .bigrow :global(.big) { font-size: 96px; }
    .bar { bottom: 20px; max-width: 560px; margin: 0 auto; width: 100%; }
    .glasses { height: 38px; }
  }
</style>
