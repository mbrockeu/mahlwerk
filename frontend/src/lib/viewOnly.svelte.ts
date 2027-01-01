// The state behind lib/viewer.ts: who asks `viewOnly()` in a template is drawn again when it changes.
import { localApi } from './local';
import { readViewer, type Viewer } from './viewer';

const KEY = 'mahlwerk.viewOnly';
const stored = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
type Device = { mahlwerkDevice?: unknown };

const state = $state({ viewer: readViewer((window as Device).mahlwerkDevice) as Viewer | null, chosen: stored() });

/** The iPad app shows the iPhone's diary; null everywhere else. */
export const viewer = () => state.viewer;
/** The switch exists where a second device can log into the same diary: with a server, not in the app's own diary. */
export const canChoose = () => !localApi() && state.viewer === null;
/** Nothing can be logged here. */
export const viewOnly = () => state.viewer !== null || (state.chosen && canChoose());

export function setViewOnly(on: boolean) {
  state.chosen = on;
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* private mode: until the page closes */ }
}

/** The native side reports a change; `loaded` runs when another state of the data is there. */
export function onViewerChange(loaded: () => void): () => void {
  const on = (e: Event) => {
    if (!state.viewer) return; // the kind of use never changes on an open page: the app loads it again
    const next = readViewer((e as CustomEvent).detail);
    if (!next) return;
    const before = state.viewer;
    state.viewer = next;
    if (next.state === 'ready' && (before.state !== 'ready' || before.as_of !== next.as_of || before.health !== next.health)) loaded();
  };
  window.addEventListener('mahlwerk-device', on);
  return () => window.removeEventListener('mahlwerk-device', on);
}

/** Ask the native side for a newer state of the data, or to open the choice of how the app is used. An app without the op: nothing happens. */
export async function askViewer(action: 'refresh' | 'choose'): Promise<void> {
  const native = (window as { webkit?: { messageHandlers?: { mahlwerkNative?: { postMessage(m: unknown): Promise<unknown> } } } }).webkit?.messageHandlers?.mahlwerkNative;
  try { await native?.postMessage({ op: 'viewer', action }); } catch { /* the state on screen stays */ }
}
