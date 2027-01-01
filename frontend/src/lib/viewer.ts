// Looking without logging: the pure part (tests/viewer.test.mjs). Two ways lead there:
// - the iPad app shows the diary of the iPhone from its iCloud backup: the native side sets `window.mahlwerkDevice.viewer`
//   (ts/PORTING.md "Viewer"), the core refuses every write as well;
// - a switch in the profile for this device ("only look"), for whoever logs elsewhere into the same server.

export type ViewerState = 'loading' | 'ready' | 'missing' | 'icloud_off' | 'broken';
export interface Viewer { state: ViewerState; as_of: string | null; health: 'ok' | 'off' | null }

const STATES: ViewerState[] = ['loading', 'ready', 'missing', 'icloud_off', 'broken'];

/** What the native side says, checked; null when this is not a viewer. An unknown state counts as `loading`. */
export function readViewer(device: unknown): Viewer | null {
  const v = (device as { viewer?: unknown } | null | undefined)?.viewer;
  if (!v || typeof v !== 'object') return null;
  const { state, as_of, health } = v as Record<string, unknown>;
  return {
    state: STATES.includes(state as ViewerState) ? (state as ViewerState) : 'loading',
    as_of: typeof as_of === 'string' && !Number.isNaN(Date.parse(as_of)) ? as_of : null,
    health: health === 'ok' || health === 'off' ? health : null,
  };
}

/** Writes that are no logging and stay possible with the switch: signing in and out, the account, the admin area, and what the page
 * remembers about itself (the tour, the arrangement). Everything else is refused. The viewer of the iPad app allows none of them. */
const KEEPS = /^(auth\/|admin\/|connect\/app$|me$|me\/settings$|me\/demo-view\/|badges\/seen$)/;
export const mayWrite = (method: string, path: string, inViewer: boolean): boolean =>
  method === 'GET' || method === 'HEAD' || (!inViewer && KEEPS.test(path));

export const STALE_DAYS = 3;
/** The data is so old that the page says so. */
export const isStale = (asOf: string | null, now: number): boolean => asOf !== null && now - Date.parse(asOf) > STALE_DAYS * 86_400_000;
