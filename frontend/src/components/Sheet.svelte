<script lang="ts" module>
  // where the page behind stood when the first sheet opened: iOS scrolls it to get at a field and leaves it there
  let pageY = 0;
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import { t } from '../lib/i18n';
  import { PAGE_WIDE } from '../lib/media.svelte';
  import { dragOffset, swipeDecision } from '../lib/sheetSwipe';
  import Icon from './Icon.svelte';

  let { title, onclose, onback, children, footer, tall = false, label }:
    { title: string; onclose: () => void; onback?: () => void; children: Snippet; footer?: Snippet; tall?: boolean; label?: string } = $props();

  let sheet: HTMLDivElement;
  let backdrop: HTMLDivElement;
  let body: HTMLDivElement;
  let zone: HTMLDivElement;
  let opener: Element | null = null;
  let wrap: HTMLDivElement;
  // Everything behind the sheet is made inert: the siblings of the sheet and of each of its ancestors up to <body>. A sheet
  // is often rendered inside the view (in <main>), so <main> itself must stay usable. Each sheet undoes only what it set,
  // which keeps stacked sheets right.
  function makeBehindInert(): HTMLElement[] {
    const set: HTMLElement[] = [];
    for (let node: HTMLElement | null = wrap; node && node !== document.body; node = node.parentElement) {
      for (const sib of node.parentElement?.children ?? []) {
        if (sib === node || !(sib instanceof HTMLElement) || sib.hasAttribute('inert')) continue;
        if (sib.tagName === 'SCRIPT' || sib.tagName === 'STYLE' || sib.classList.contains('toast-live')) continue; // toasts (undo) stay usable
        sib.setAttribute('inert', '');
        set.push(sib);
      }
    }
    return set;
  }

  onMount(() => {
    opener = document.activeElement;
    if (!document.body.classList.contains('locked')) pageY = window.scrollY;
    document.body.classList.add('locked');
    const inerted = makeBehindInert();
    sheet.focus({ preventScroll: true });
    const vv = window.visualViewport;
    vv?.addEventListener('resize', keyboard);
    vv?.addEventListener('scroll', keyboard);
    return () => {
      vv?.removeEventListener('resize', keyboard);
      vv?.removeEventListener('scroll', keyboard);
      const others = document.querySelectorAll('.sheet-wrap').length;
      inerted.forEach((el) => el.removeAttribute('inert'));
      document.body.classList.remove('keys');
      if (others <= 1) { document.body.classList.remove('locked'); if (typed && location.hash === hash) pageBack(); }
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  });

  // The on-screen keyboard of iOS lies over the page instead of making it smaller, and iOS often also pushes the page up under it
  // (`offsetTop`), so that the head of the sheet leaves the screen. While the keys are there the sheet therefore lives in exactly the part
  // that can be seen (the visual viewport), whichever way iOS got there. Measured in the app (iOS 27): `innerHeight` shrinks with the keys,
  // `clientHeight` does not; with larger text `scale` is above 1 all the time, so pinch zoom is told by the width instead.
  let typed = false; // the keys were open in this sheet
  const hash = location.hash;
  let seen = $state<{ top: number; height: number } | null>(null);
  function keyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    const page = document.documentElement;
    const open = vv.width > page.clientWidth * 0.95 && page.clientHeight - vv.height > 80;
    const next = open ? { top: Math.max(0, Math.round(vv.offsetTop)), height: Math.round(vv.height) } : null;
    if (next?.top === seen?.top && next?.height === seen?.height) return;
    if (seen && !next) pageBack();
    seen = next;
    if (next) typed = true;
    document.body.classList.toggle('keys', next !== null);
    if (next) requestAnimationFrame(reveal); // the room changes in several steps while the keys slide in: after each one
  }
  /** Put the page behind back to where it was. */
  function pageBack() { if (Math.abs(window.scrollY - pageY) > 1) window.scrollTo({ top: pageY, behavior: 'instant' }); }
  /** Bring the field being typed in to the middle of the scrolling part. By hand, not with scrollIntoView: that would move the page as well. */
  function reveal() {
    const field = document.activeElement;
    if (!seen || !(field instanceof HTMLElement) || field === body || !body?.contains(field)) return;
    const f = field.getBoundingClientRect(), b = body.getBoundingClientRect();
    body.scrollTop += f.top + f.height / 2 - (b.top + b.height / 2);
  }
  // another field while the keys are already there, and once more when iOS has finished its own scrolling
  const focused = () => { requestAnimationFrame(reveal); window.setTimeout(() => { keyboard(); reveal(); }, 400); };

  // ---- swipe down to close (phone layout: a sheet comes from the bottom; wider it is a centred dialog and has no grip) ----
  // Pointer events on the grip and the head (touch and mouse); the content follows only while it is scrolled to the very top, with touch events
  // (they may be cancelled, a pointer stream of a scrolling area may not). Inputs, sliders, selects and sideways scrolling rows never start a drag.
  const phone = () => !matchMedia(PAGE_WIDE).matches;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let startY = 0;
  let startT = 0;
  let dy = 0;
  let dragging = false;

  const place = (y: number) => {
    dy = y;
    sheet.style.transition = 'none';
    sheet.style.transform = y ? `translateY(${y}px)` : '';
    backdrop.style.opacity = String(Math.max(0.25, 1 - y / (sheet.offsetHeight * 1.2)));
  };
  /** Closing is the owner's call (it may ask first or refuse): when the sheet is still there afterwards it comes back. */
  function closeNow() {
    onclose();
    window.setTimeout(() => {
      if (!sheet?.isConnected) return;
      sheet.style.transition = reduced() ? 'none' : 'transform 240ms cubic-bezier(0.2, 0.9, 0.25, 1.1)';
      sheet.style.transform = '';
      backdrop.style.transition = '';
      backdrop.style.opacity = '';
      dy = 0;
    }, 80);
  }
  function settle() {
    const verdict = swipeDecision(dy, performance.now() - startT, sheet.offsetHeight);
    dragging = false;
    if (verdict === 'close') {
      if (reduced()) { closeNow(); return; }
      sheet.style.transition = 'transform 200ms ease-in';
      sheet.style.transform = 'translateY(100%)';
      backdrop.style.transition = 'opacity 200ms';
      backdrop.style.opacity = '0';
      window.setTimeout(closeNow, 190);
    } else {
      sheet.style.transition = reduced() ? 'none' : 'transform 240ms cubic-bezier(0.2, 0.9, 0.25, 1.1)';
      sheet.style.transform = '';
      backdrop.style.opacity = '';
      dy = 0;
    }
  }
  function zoneDown(e: PointerEvent) {
    if (!phone() || (e.pointerType === 'mouse' && e.button !== 0) || (e.target as Element).closest('button')) return;
    zone.setPointerCapture(e.pointerId);
    dragging = true;
    startY = e.clientY;
    startT = performance.now();
    dy = 0;
  }
  function zoneMove(e: PointerEvent) { if (dragging) place(dragOffset(e.clientY - startY)); }
  function zoneUp(e: PointerEvent) {
    if (!dragging) return;
    if (zone.hasPointerCapture(e.pointerId)) zone.releasePointerCapture(e.pointerId);
    if (e.type === 'pointercancel') { dy = 0; place(0); dragging = false; sheet.style.transition = ''; return; }
    settle();
  }

  /** Something in the way of a drag from the content: a field, a slider or a row that scrolls sideways. */
  function blocked(el: Element | null): boolean {
    for (let n: Element | null = el; n && n !== body; n = n.parentElement) {
      if (n.matches('input, textarea, select, [contenteditable], [role="slider"]')) return true;
      if (n.scrollWidth > n.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true;
    }
    return false;
  }
  let tx = 0;
  let ty = 0;
  let armed = false;
  function touchStart(e: TouchEvent) {
    armed = phone() && e.touches.length === 1 && body.scrollTop <= 0 && !blocked(e.target as Element);
    dragging = false;
    tx = e.touches[0].clientX;
    ty = e.touches[0].clientY;
  }
  function touchMove(e: TouchEvent) {
    if (!armed) return;
    const x = e.touches[0].clientX;
    const y = e.touches[0].clientY;
    if (!dragging) {
      if (body.scrollTop > 0) { armed = false; return; }
      if (y - ty > 10 && y - ty > Math.abs(x - tx)) { dragging = true; startY = ty; startT = performance.now(); }
      else if (Math.abs(x - tx) > 10 || ty - y > 6) { armed = false; return; }
      else return;
    }
    e.preventDefault();
    place(dragOffset(y - startY));
  }
  function touchEnd() {
    if (dragging) settle();
    armed = false;
  }
  $effect(() => {
    body.addEventListener('touchstart', touchStart, { passive: true });
    body.addEventListener('touchmove', touchMove, { passive: false });
    body.addEventListener('touchend', touchEnd);
    body.addEventListener('touchcancel', touchEnd);
    return () => {
      body.removeEventListener('touchstart', touchStart);
      body.removeEventListener('touchmove', touchMove);
      body.removeEventListener('touchend', touchEnd);
      body.removeEventListener('touchcancel', touchEnd);
    };
  });

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.stopPropagation(); onclose(); return; }
    if (e.key !== 'Tab') return;
    // keep focus inside the sheet
    const items = [...sheet.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
</script>

<div class="sheet-wrap" class:lifted={seen !== null} style:top={seen ? `${seen.top}px` : undefined} style:bottom={seen ? 'auto' : undefined} style:height={seen ? `${seen.height}px` : undefined} bind:this={wrap}>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="backdrop" bind:this={backdrop} onclick={onclose}></div>
  <div class="sheet" class:tall bind:this={sheet} role="dialog" aria-modal="true" aria-label={label ?? title} tabindex="-1" onkeydown={keydown}>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="zone" bind:this={zone} onpointerdown={zoneDown} onpointermove={zoneMove} onpointerup={zoneUp} onpointercancel={zoneUp}>
      <div class="grip" aria-hidden="true"></div>
      <header>
        {#if onback}<button class="round" onclick={onback} aria-label={t('back')}><Icon name="left" size={22} /></button>{/if}
        <h2>{title}</h2>
        <button class="round" onclick={onclose} aria-label={t('close')}><Icon name="close" size={22} /></button>
      </header>
    </div>
    <div class="body" class:footed={!!footer} bind:this={body} onfocusin={focused}>{@render children()}</div>
    <!-- what the sheet is for (result and main button) stays in reach while the content above scrolls -->
    {#if footer}<div class="foot">{@render footer()}</div>{/if}
  </div>
</div>

<style>
  .sheet-wrap { position: fixed; inset: 0; z-index: 30; display: flex; align-items: flex-end; justify-content: center; }
  .backdrop { position: absolute; inset: 0; background: var(--scrim); animation: fade 220ms ease-out; }
  .sheet {
    position: relative; width: 100%; max-width: 480px; max-height: 92dvh; display: flex; flex-direction: column;
    background: var(--sheet); border-radius: 36px 36px 0 0; padding: 10px 20px 0; outline: none;
    animation: rise 320ms cubic-bezier(0.2, 0.9, 0.25, 1);
    box-shadow: 0 -12px 40px rgba(23, 33, 28, 0.25), 0 0 0 1px var(--sheet-edge);
  }
  .sheet.tall { height: 92dvh; }
  .lifted .sheet { max-height: calc(100% - 8px); }
  .lifted .foot { padding-bottom: 12px; }
  .lifted .backdrop { top: -100dvh; bottom: -100dvh; }
  /* whatever shows between the bar and the keys (rounded corners, a strip while they move) belongs to the sheet, not to the page behind */
  @media (max-width: 699px), (max-width: 899px) and (max-height: 699px) { .lifted .sheet::after { content: ''; position: absolute; top: 100%; left: 0; right: 0; height: 60dvh; background: var(--sheet); } }
  /* the grip and the head are the handle: a finger there moves the sheet instead of scrolling */
  .zone { touch-action: none; user-select: none; -webkit-user-select: none; }
  .grip { width: 44px; height: 5px; border-radius: 3px; background: var(--hairline); margin: 0 auto 6px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 52px; }
  header h2 { flex: 1; }
  h2 { font-family: var(--f-display); font-weight: 800; font-size: 26px; letter-spacing: -0.03em; line-height: 1.05; min-width: 0; }
  /* 5px at the sides (taken back by the margin): room for the focus ring (3px outside the field), which the scroll box would cut off */
  .body { overflow-y: auto; overscroll-behavior: contain; padding: 4px 5px calc(24px + var(--safe-b)); margin: 0 -5px; display: flex; flex-direction: column; gap: 14px; flex: 1; }
  .body.footed { padding-bottom: 16px; }
  .foot { flex-shrink: 0; margin: 0 -20px; padding: 12px 20px calc(12px + var(--safe-b)); border-top: 1.5px solid var(--hairline); background: var(--sheet); display: flex; flex-direction: column; gap: 8px; }
  @keyframes rise { from { transform: translateY(100%); } to { transform: none; } }
  @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
  /* wide screens: a centred dialog instead of a sheet from the bottom */
  @media (min-width: 900px), (min-width: 700px) and (min-height: 700px) {
    .sheet-wrap { align-items: center; }
    .sheet {
      max-width: 520px; max-height: min(820px, 90dvh); border-radius: 36px; padding-top: 22px;
      animation: dialog 260ms cubic-bezier(0.2, 0.9, 0.25, 1); box-shadow: 0 24px 70px rgba(23, 33, 28, 0.35), 0 0 0 1px var(--sheet-edge);
    }
    .sheet.tall { height: min(820px, 90dvh); }
    .grip { display: none; }
    .zone { touch-action: auto; user-select: auto; }
    .body { padding-bottom: 24px; }
    .foot { border-radius: 0 0 36px 36px; padding-bottom: 20px; }
  }
  @keyframes dialog { from { opacity: 0; transform: translateY(16px) scale(0.97); } to { opacity: 1; transform: none; } }
</style>
