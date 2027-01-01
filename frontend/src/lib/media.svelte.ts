// A media query as reactive state: `const wide = media('(min-width: 1100px)')`, then `wide.on`.
export function media(query: string) {
  const q = window.matchMedia(query);
  const state = $state({ on: q.matches });
  q.addEventListener('change', () => { state.on = q.matches; });
  return state;
}

/** Wide windows (from 1100 px, so also a tablet held sideways) get the split layouts of Products and Weight. */
export const wide = media('(min-width: 1100px)');

/** The page with the navigation rail and two columns: from 900 px, and a tablet held upright from 700 px (a phone held sideways is wide
 * too, but too low for the rail). The same condition stands in every `@media` of the components: change them together. */
export const PAGE_WIDE = '(min-width: 900px), (min-width: 700px) and (min-height: 700px)';
export const pageWide = media(PAGE_WIDE);

/** Room for a second column INSIDE the page (profile sidebar, the detail beside the food table): not yet on a tablet held upright. */
export const sidePanel = media('(min-width: 900px)');

/** Phone layout: everything that is not `PAGE_WIDE`. */
export const phone = media('(max-width: 699px), (max-width: 899px) and (max-height: 699px)');

/** No mouse (phone, tablet): hints name only tapping, not hovering or arrow keys. */
export const touch = media('(hover: none)');
