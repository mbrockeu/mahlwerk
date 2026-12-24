import type { FoodPiece } from './types';

/** Spoon measures: "2 × heaped teaspoon" instead of grams, for foods one really takes by the spoon (sugar, flour, oil, honey, quark …).
 *  What a spoon weighs depends on the food, so it is looked up by the name; the values are rounded rules of thumb (≈). A person who knows
 *  better sets the food's piece to "teaspoon = 6 g" (or tablespoon): the other three spoons follow. The diary itself stays in g or ml. */
export type SpoonKey = 'tl' | 'tlh' | 'el' | 'elh';
export const SPOON_KEYS: SpoonKey[] = ['tl', 'tlh', 'el', 'elh'];
export interface Spoons {
  /** Grams (ml) per spoon; heaped ones are missing for liquids. */
  grams: Partial<Record<SpoonKey, number>>;
  /** Set by a person for this food (else ≈). */
  own: boolean;
}

/** A heaped spoon of a powder or a spread holds a good half more than a level one. */
const HEAP = 1.6;
type Kind = 'heap' | 'liquid';
/** Word endings (German compounds carry the noun last) -> level teaspoon, level tablespoon (g). The longest ending that fits wins. */
const TABLE: [string, number, number, Kind][] = [
  ['öl oel oil', 4, 10, 'liquid'],
  ['essig vinegar zitronensaft limettensaft kondensmilch sahne schlagsahne soße sosse sauce dressing', 5, 15, 'liquid'],
  ['sirup syrup dicksaft', 7, 20, 'liquid'],
  ['honig honey', 10, 20, 'heap'],
  ['konfitüre marmelade gelee aufstrich jam', 7, 20, 'heap'],
  ['butter margarine schmalz ghee', 5, 12, 'heap'],
  ['mus nussbutter erdnussbutter mandelbutter tahin tahini hummus creme crème fraiche fraîche pesto senf mustard ketchup mayonnaise mayo remoulade tomatenmark apfelmark', 5, 15, 'heap'],
  ['quark joghurt jogurt yogurt yoghurt skyr schmand sauerrahm rahm frischkäse mascarpone ricotta', 5, 15, 'heap'],
  ['zucker sugar xylit erythrit xucker', 5, 15, 'heap'],
  ['puderzucker', 3, 10, 'heap'],
  ['salz salt', 6, 18, 'heap'],
  ['mehl flour stärke starch natron semmelbrösel brösel', 3, 10, 'heap'],
  ['pulver powder kakao cocoa', 3, 8, 'heap'],
  ['kaffeepulver', 2, 5, 'heap'],
  ['zimt cinnamon', 2, 6, 'heap'],
  ['grieß griess semolina müsli muesli granola rosinen raisins', 4, 12, 'heap'],
  ['flocken oats', 3, 10, 'heap'],
  ['kleie', 2, 5, 'heap'],
  ['samen saat sesam mohn chia kürbiskern kürbiskerne sonnenblumenkern sonnenblumenkerne pinienkerne leinsaat flohsamenschalen seeds', 3, 10, 'heap'],
  ['raspel raspeln streusel', 3, 8, 'heap'],
];
const ENDINGS = TABLE.flatMap(([words, tl, el, kind]) => words.split(' ').map((w) => ({ w, tl, el, kind }))).sort((a, b) => b.w.length - a.w.length);
/** The whole word, or the end of a compound ("Rapsöl", "Rohrzucker"). */
const fits = (word: string, ending: string) => word === ending || (word.endsWith(ending) && word.length >= ending.length + 2);
/** The food is something else that merely names the ingredient ("Honig Kekse", "Quark-Plunder", "Chips Salz & Essig"). */
const NOT = ('brot brote brötchen toast kuchen torte törtchen schnitte schnitten keks kekse plätzchen gebäck riegel waffel waffeln plunder schnecke schnecken kranz '
  + 'hörnchen croissant brezel brezeln stange stangen sticks strudel tasche taschen knödel pudding dessert speise suppe eintopf salat pizza burger '
  + 'nudeln pasta chips flips cracker popcorn nüsse erdnüsse cashews mandeln pistazien bonbon bonbons schokolade praline pralinen eiscreme eis '
  + 'getränk drink shake smoothie limonade brause cola tee milch windbeutel eclairs krokant früchte cannelloni ravioli snack snacks sardinen hering heringe thunfisch lachs filet stielmus '
  + 'bread bun cake cookie cookies biscuit biscuits bar bars waffle waffles soup salad chocolate crisps nuts almonds peanuts ice milk').split(' ');
const NOT_ENDING = NOT.filter((w) => w.length >= 5);
/** Prepared with water, or not spoonable in that form. */
const PREPARED = /\b(gekocht|gebacken|gebraten|gedünstet|gedämpft|geschmort|zubereitet|abgetropft|cooked|boiled|baked|fried|drained)\b|\btrink|\bsprüh/;
const GROUND_NUTS = /(nuss|nüsse|mandeln?|almonds?|nuts?)\b/;

const nice = (v: number) => (v < 10 ? Math.round(v * 2) / 2 : Math.round(v));

/** Level spoons of a food by its name, or null when a spoon is no sensible measure for it. */
export function spoonWeights(name: string | null | undefined): { tl: number; el: number; kind: Kind } | null {
  const full = (name ?? '').normalize('NFC').toLowerCase();
  if (!full || PREPARED.test(full)) return null;
  // what the food IS stands before the first comma, bracket or "with/in/from …"
  const head = full.split(/[,(/]|\s(?:mit|in|im|aus|ohne|auf|und|with|from|without|on|and|&|\+)\s/)[0];
  const list = head.match(/[\p{L}]+/gu) ?? [];
  if (/\b(gemahlen|gehackt|gehobelt|ground|chopped)/.test(full) && GROUND_NUTS.test(head)) return { tl: 3, el: 8, kind: 'heap' };
  if (list.some((w) => NOT.includes(w) || NOT_ENDING.some((n) => w.endsWith(n)))) return null;
  for (const e of ENDINGS) if (list.some((w) => fits(w, e.w))) return { tl: e.tl, el: e.el, kind: e.kind };
  return null;
}

/** A piece that is itself a level spoon ("Teelöffel", "EL", "tablespoon"): which one. */
export function spoonOfPiece(piece: { label: string } | null | undefined): 'tl' | 'el' | null {
  const l = (piece?.label ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (/^(tl|teelöffel|teeloeffel|tsp|teaspoon)$/.test(l)) return 'tl';
  return /^(el|esslöffel|eßlöffel|essloeffel|tbsp|tablespoon)$/.test(l) ? 'el' : null;
}

/** The spoons of a food: by its name, scaled to the person's own teaspoon or tablespoon when there is one. */
export function spoonsOf(food: { name: string | null | undefined; unit: 'g' | 'ml'; piece?: FoodPiece | null }): Spoons | null {
  const known = spoonWeights(food.name);
  const which = spoonOfPiece(food.piece);
  if (!known && !which) return null;
  // in ml a spoon is a volume, whatever the food weighs
  const base = food.unit === 'ml' ? { tl: 5, el: 15, kind: 'liquid' as Kind } : known ?? { tl: 5, el: 15, kind: 'heap' as Kind };
  const factor = which && food.piece ? food.piece.grams / base[which] : 1;
  const tl = which === 'tl' ? food.piece!.grams : nice(base.tl * factor);
  const el = which === 'el' ? food.piece!.grams : nice(base.el * factor);
  const grams: Spoons['grams'] = { tl, el };
  if (base.kind === 'heap') { grams.tlh = nice(tl * HEAP); grams.elh = nice(el * HEAP); }
  return { grams, own: !!which && food.piece?.source !== 'default' };
}
