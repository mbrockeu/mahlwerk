// Hash routing: #/, #/history?range=30, #/products, #/recipes, #/weight, #/profile, #/profile/<section>, #/badges
import { t } from './i18n';
export type Route = 'today' | 'history' | 'products' | 'recipes' | 'weight' | 'profile' | 'badges' | 'admin';
const ROUTES: Record<string, Route> = {
  '': 'today', '/': 'today', '/history': 'history', '/products': 'products', '/recipes': 'recipes', '/weight': 'weight', '/profile': 'profile', '/badges': 'badges', '/admin': 'admin',
};
const split = (): [string, string] => {
  const hash = location.hash.replace(/^#/, '');
  const i = hash.indexOf('?');
  return i < 0 ? [hash, ''] : [hash.slice(0, i), hash.slice(i + 1)];
};
// old links: #/products?tab=recipes (recipes used to be a tab of the product page) now lead to the recipe page
const legacy = () => {
  const [path, query] = split();
  if (path === '/products' && new URLSearchParams(query).get('tab') === 'recipes') history.replaceState(null, '', '#/recipes');
};
/** The sections of the profile page (#/profile/<id>); the page stays the same route, so its unsaved goals survive a switch. */
export type ProfileSection = 'goals' | 'look' | 'diary' | 'data' | 'connections' | 'account' | 'about';
const PROFILE_PREFIX = '/profile/';
const parse = (): Route => { legacy(); const path = split()[0]; return ROUTES[path] ?? (path.startsWith(PROFILE_PREFIX) ? 'profile' : 'today'); };
const parseSub = (): string => { const path = split()[0]; return path.startsWith(PROFILE_PREFIX) ? path.slice(PROFILE_PREFIX.length).replace(/\/+$/, '') : ''; };

export const router = $state({ route: parse(), query: new URLSearchParams(split()[1]), sub: parseSub() });
/** Every page gets its own document title (WCAG 2.4.2): "<page> – Mahlwerk". */
const TITLE_KEY = { today: 'navToday', history: 'historyTitle', products: 'productsTitle', recipes: 'recipesTitle', weight: 'weightTitle', profile: 'gpTitle', badges: 'badgesTitle', admin: 'admTitle' } as const;
const setTitle = () => { document.title = `${t(TITLE_KEY[router.route])} – Mahlwerk`; };
setTitle();
/** A view with unsaved work can hold navigation back: `block(target)` returns true to stop it (the hash is put back). */
export const guard: { block: null | ((targetHash: string) => boolean) } = { block: null };
let lastHash = location.hash;
/** The hash shown before the current one (null right after loading): lets a page link back to where the person came from. */
export const came = $state<{ from: string | null }>({ from: null });
window.addEventListener('hashchange', () => {
  const route = parse();
  if (guard.block && route !== router.route && guard.block(location.hash)) {
    history.replaceState(null, '', lastHash || '#/');
    return;
  }
  came.from = lastHash;
  lastHash = location.hash;
  const changed = route !== router.route;
  router.route = route;
  setTitle();
  router.query = new URLSearchParams(split()[1]);
  router.sub = parseSub();
  if (changed) window.scrollTo({ top: 0 });
});

export const hrefOf = (route: Route) => (route === 'today' ? '#/' : `#/${route}`);
export const profileHref = (section: ProfileSection) => `#/profile/${section}`;
export const navigate = (route: Route, section?: ProfileSection) => { location.hash = route === 'profile' && section ? profileHref(section) : hrefOf(route); };

/** Replace the query of the current route (no new history entry, no scroll). */
export function setQuery(params: Record<string, string>) {
  const query = new URLSearchParams(params);
  const text = query.toString();
  history.replaceState(null, '', `${hrefOf(router.route)}${text ? `?${text}` : ''}`);
  router.query = query;
}
