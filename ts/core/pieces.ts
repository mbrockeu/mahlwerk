// Typical piece sizes of common basic foods (BLS 4.0 codes), so that the amount dialog can start with "1 × roll (≈ 50 g)" instead of 100 g.
//
// These are rounded rules of thumb (≈), not measurements: a person who knows better sets their own piece, which always wins. The grams are
// the edible part in the state of the BLS entry (raw or cooked, as that entry says); BLS gives every food in g, so a glass of a drink is
// counted by its weight too. Keys are BLS codes, never names (names change between releases). A food is listed only where one piece is a
// natural unit to count (a roll, a slice, an apple, a glass); where it is not, a missing entry is better than a bad start value.
// ts/tests/pieces.test.ts checks the shape and that every code exists in the BLS catalogue (when the file is at hand).

export interface DefaultPiece {
  label_de: string;
  label_en: string;
  /** The weight of one piece (g). */
  grams: number;
}

/** One piece size for a list of BLS codes. */
const g = (label_de: string, label_en: string, grams: number, codes: string): [string, DefaultPiece][] =>
  codes.split(/\s+/).filter(Boolean).map((code) => [code, { label_de, label_en, grams }]);

const GROUPS: [string, DefaultPiece][][] = [
  // bread and baked goods
  g('Brötchen', 'Roll', 50, `B511000 B511100 B511200 B515500 B516300 B516400 B517700 B551000 B551200
    B551400 B551600 B551700 B551800 B781300`),
  g('Brötchen', 'Roll', 55, `B521000 B521100 B521200 B526300 B526400 B531000 B561000`),
  g('Brötchen', 'Roll', 60, `B401000 B411000 B421000 B491000 B591000 B8A2000`),
  g('Eiweißbrötchen', 'Protein roll', 60, `B881200`),
  g('Rosinenbrötchen', 'Raisin roll', 60, `D7A5500`),
  g('Brezel', 'Pretzel', 100, `B723000 B723100`),
  g('Croissant', 'Croissant', 50, `D771600 D9A4900`),
  g('Scheibe', 'Slice', 50, `B101000 B107300 B107900 B111000 B111700 B111800 B121000 B121500 B121600
    B122000 B131000 B221000 B227300 B227700 B231000 B271000 B275500 B275700
    B277300 B277700 B710500`),
  g('Scheibe', 'Slice', 45, `B251000 B255500 B255700 B257300 B257700`),
  g('Scheibe', 'Slice', 40, `B311000`),
  g('Scheibe', 'Slice', 35, `B780500 B881100`),
  g('Scheibe Toast', 'Slice of toast', 28, `B111200 B254000 B314000 B314100 B8A8000`),
  g('Scheibe Toast', 'Slice of toast', 25, `B111272 B314072 B314172 B8A8072 B254072`),
  g('Scheibe', 'Slice', 10, `B6A2000 B6A2100 B6A2200 B6A2300 B6A2400 B6A2500 B6A2700 B6A3100 B6A4000
    B6A1000`),
  g('Tortilla', 'Tortilla', 45, `B783012`),
  g('Donut', 'Donut', 60, `D741600`),
  g('Amerikaner', 'Glazed cake', 90, `D750100`),
  g('Muffin', 'Muffin', 80, `D400400 D400800`),
  g('Zimtschnecke', 'Cinnamon roll', 90, `D7A5300`),
  g('Windbeutel', 'Cream puff', 70, `D720200`),
  g('Scone', 'Scone', 60, `D7A3000`),
  g('Waffel', 'Waffle', 40, `D621000`),
  g('Butterkeks', 'Butter biscuit', 4, `D630400`),
  g('Doppelkeks', 'Sandwich biscuit', 12, `D630600`),
  g('Löffelbiskuit', 'Ladyfinger', 6, `D710200`),
  g('Keks', 'Biscuit', 8, `D793100 D7B5000`),
  g('Cookie', 'Cookie', 25, `D7A2000`),
  g('Lebkuchen', 'Gingerbread', 40, `D650400 D652400 D650600 D6A3000`),
  g('Zwieback', 'Rusk', 8, `D024000 D025000 D026000 D032000 D034000 D035000 D036000 D038000`),
  g('Cracker', 'Cracker', 4, `D050000`),
  g('Salzstange', 'Pretzel stick', 3, `D064000`),
  g('Handvoll', 'Handful', 30, `D041000 K280100 K290100 C546000`),
  g('Stück Kuchen', 'Slice of cake', 100, `D131200 D130100 D1A3000 D181300 D466100`),
  g('Stück Kuchen', 'Slice of cake', 130, `D461200 D470100 D480200 D4A3000`),
  g('Stück Kuchen', 'Slice of cake', 80, `D461500 D461700 D470300 D1A1000 D187200 D187300`),
  g('Stück Kuchen', 'Slice of cake', 60, `D422600 D431100 D431200 D431700 D440300 D4A8700 D4A8300 D4A8400`),
  g('Stück Kuchen', 'Slice of cake', 70, `D433300`),
  // cereals, rice, pasta
  g('Portion', 'Portion', 30, `C515000 C515400 C515600`),
  g('Portion', 'Portion', 45, `C512000 C512300 C512600 C513300 C514200 C538000`),
  g('Portion', 'Portion', 40, `C133000 C123000 C113000 C143000 C236100 C552000`),
  g('Portion roh', 'Portion, raw', 75, `C351000 C352000 C359000 C353100`),
  g('Portion gekocht', 'Portion, cooked', 180, `C351032 C352032 C359032 C353132`),
  g('Portion gekocht', 'Portion, cooked', 150, `C119132 C119232 C118032 C118122 C320032 C334032 C335032`),
  g('Portion roh', 'Portion, raw', 100, `E432000 E401000 E510000 E530000 E438000 E632000 E632100 E632200 E632300
    E811000 E612000 E612100`),
  g('Portion gekocht', 'Portion, cooked', 250, `E432032 E401032 E500032 E530032 E438032 E632032 E632132 E632232 E632332
    E811032 E612032 E612132`),
  g('Reiswaffel', 'Rice cake', 8, `C532700 C532800`),
  g('Handvoll', 'Handful', 15, `C518000 C519000 C533000`),
  g('Portion', 'Portion', 150, `K130200 K130262 K130492 X654042`),
  g('Kartoffel', 'Potato', 120, `K110100 K110132 K120100 K120134`),
  // eggs
  g('Ei (M)', 'Egg (M)', 55, `E111100 E111132 E111162 E111182 E107122`),
  g('Eigelb', 'Egg yolk', 18, `E112100 E112132`),
  g('Eiklar', 'Egg white', 33, `E113100 E113132`),
  g('Wachtelei', 'Quail egg', 10, `E106100 E101132`),
  g('Pfannkuchen', 'Pancake', 80, `X924012 X925012 X929212`),
  g('Pizza', 'Pizza', 300, `X912033 X912133 X912233 X912363 X912412 X914133 X914233 X915113 X915233
    X915333`),
  // fruit
  g('Apfel', 'Apple', 160, `F110100`),
  g('Apfel', 'Apple', 150, `F120100`),
  g('Birne', 'Pear', 150, `F130100`),
  g('Banane', 'Banana', 100, `F503100`),
  g('Orange', 'Orange', 150, `F603100`),
  g('Mandarine', 'Mandarin', 60, `F606100`),
  g('Clementine', 'Clementine', 50, `F607100 F608100`),
  g('Kiwi', 'Kiwi', 80, `F514100`),
  g('Pfirsich', 'Peach', 150, `F203100`),
  g('Nektarine', 'Nectarine', 150, `F202100`),
  g('Aprikose', 'Apricot', 40, `F201100`),
  g('Pflaume', 'Plum', 35, `F220100`),
  g('Zwetschge', 'Damson plum', 25, `F223100`),
  g('Kirsche', 'Cherry', 7, `F211100 F212100`),
  g('Handvoll', 'Handful', 100, `F310100 F311100 F312100`),
  g('Handvoll', 'Handful', 50, `F302100 F304100 F303100`),
  g('Erdbeere', 'Strawberry', 15, `F301100`),
  g('Mango', 'Mango', 200, `F516100`),
  g('Scheibe', 'Slice', 80, `F501100`),
  g('Scheibe', 'Slice', 30, `F501902 F5A1902 F591902`),
  g('Grapefruit', 'Grapefruit', 200, `F604100`),
  g('Avocado', 'Avocado', 150, `F502100`),
  g('Spalte', 'Wedge', 150, `F533100 F532100`),
  g('Spalte', 'Wedge', 250, `F535100`),
  g('Kaki', 'Persimmon', 150, `F507100`),
  g('Feige', 'Fig', 50, `F505100`),
  g('Feige', 'Fig', 15, `F505400`),
  g('Dattel', 'Date', 10, `F504400`),
  g('Backpflaume', 'Prune', 8, `F220400`),
  g('Aprikose', 'Apricot', 8, `F201400`),
  g('Handvoll', 'Handful', 30, `F840100 F414400`),
  g('Glas', 'Glass', 200, `F603600 F110600 F310600 F311600 F312600 N256000 N257000 N258000 N262000
    N271000 N210000 N312000 N330000 N331000 N340000 N352000 N311000 N019000`),
  // vegetables
  g('Tomate', 'Tomato', 100, `G561100`),
  g('Gurke', 'Cucumber', 350, `G520100`),
  g('Paprika', 'Bell pepper', 150, `G541100 G542100 G543100`),
  g('Möhre', 'Carrot', 70, `G620100`),
  g('Zwiebel', 'Onion', 80, `G480100`),
  g('Schalotte', 'Shallot', 25, `G485100`),
  g('Knoblauchzehe', 'Garlic clove', 4, `G490100`),
  g('Zucchini', 'Zucchini', 200, `G582100`),
  g('Aubergine', 'Aubergine', 300, `G510100`),
  g('Kohlrabi', 'Kohlrabi', 200, `G331100`),
  g('Spargelstange', 'Asparagus spear', 25, `G450100`),
  g('Radieschen', 'Radish', 10, `G691100`),
  g('Champignon', 'Mushroom', 20, `K701100`),
  g('Portion', 'Portion', 150, `G312100 G311100 G350100`),
  g('Portion', 'Portion', 60, `G103100 G105100 G107100 G108100`),
  g('Handvoll', 'Handful', 20, `G130100 G104100`),
  g('Gewürzgurke', 'Pickle', 40, `G520802`),
  g('Cornichon', 'Gherkin', 8, `G890902`),
  g('Olive', 'Olive', 4, `H510802 H520800`),
  // dairy, fats, spreads
  g('Glas', 'Glass', 200, `M111100 M111200 M111300 M114200 M114300 M021000 M150000 M130100 M130300
    M121300 M206100 M206200 M206300 C650000 C660000 H800000 H841100 N120000
    N127000 N128000 N130000 N110000 N160000`),
  g('Becher', 'Cup', 150, `M141100 M141200 M141300 M148300 M1B1100 M1B2200 M1E3300 M241100 M241200
    M241300 M246000 M248000 M276300 M2A3200 M2A3300 M2A9200 M2J1100 M2J2100
    M2K7200 M2R7300 M2R8300 M2R9300 M710100`),
  g('Becher', 'Cup', 200, `M711100 M711300`),
  g('Portion', 'Portion', 125, `M713100 M713200 M713300 M713500 M713700`),
  g('Scheibe', 'Slice', 25, `M304600 M401400 M401500 M401600 M401700 M402400 M402500 M402600 M403400
    M403500 M403600 M403700 M403800 M501600 M501700 M501800 M301300 M301700
    M302600 M302700 M307700`),
  g('Scheibe', 'Slice', 20, `M810300 M810400 M810500 M810600`),
  g('Kugel', 'Ball', 125, `M032100 M0A1000`),
  g('Portion', 'Portion', 20, `M820100 M820200 M820500 M820600 M710700 M710800`),
  g('Portion', 'Portion', 10, `M171500 M182400 M182500 M181400 Q611000 Q620000 Q630000 Q640000 Q6A4000
    Q6A6000 Q400000 Q440000 Q4A1000 Q4A4000 Q4C4000`),
  g('Esslöffel', 'Tablespoon', 10, `Q120000 Q180000 Q320000 Q550000 H430100 H310100 H410100 H480100 H420100`),
  g('Teelöffel', 'Teaspoon', 10, `S120000`),
  g('Teelöffel', 'Teaspoon', 5, `S111000 S112000`),
  g('Portion aufs Brot', 'Portion on bread', 20, `S131100 S132000 S134000 S135000`),
  g('Portion aufs Brot', 'Portion on bread', 15, `S145000`),
  g('Esslöffel', 'Tablespoon', 15, `H880200 H110800 H212800 H130800 Q901000`),
  g('Portion', 'Portion', 30, `H960000`),
  // sweets
  g('Stück', 'Piece', 5, `S530000 S539900 S550000 S560000 S570000 S580000 S536000 S537000 S538000
    S532000`),
  g('Praline', 'Chocolate', 12, `S610000 S620000 S622000 S622100 S622600 S624000`),
  g('Schokokuss', 'Chocolate marshmallow', 15, `S582200`),
  g('Handvoll', 'Handful', 30, `S361000 S342000`),
  g('Riegel', 'Bar', 25, `S830000`),
  g('Riegel', 'Bar', 35, `S820000`),
  g('Kugel', 'Scoop', 50, `S242000 S243000`),
  // nuts
  g('Handvoll', 'Handful', 25, `H210100 H210200 H210600 H210710 H120100 H130100 H130610 H170100 H170600
    H170610 H170700 H250100 H250600 H250700`),
  g('Handvoll', 'Handful', 30, `H110600 H110700`),
  g('Paranuss', 'Brazil nut', 5, `H180100`),
  g('Portion', 'Portion', 150, `H730132 H730032 H742132 H740132 H720902 H750132`),
  // meat, sausage, fish
  g('Scheibe', 'Slice', 5, `W140000 W141100 W142000 W143000 W145000`),
  g('Scheibe', 'Slice', 20, `W271000 W275000 W254000 W231100 W234000 W273100 W245000 W255100 W241000`),
  g('Portion aufs Brot', 'Portion on bread', 15, `W121100 W327000 W313000 W323000 W329000`),
  g('Scheibe', 'Slice', 100, `W256100 W255700`),
  g('Bratwurst', 'Bratwurst', 100, `W222100 W222172 W221000 W221072 W183000`),
  g('Bockwurst', 'Bockwurst', 110, `W211100 W211132`),
  g('Würstchen', 'Sausage', 50, `W211200 W213000 W212000`),
  g('Weißwurst', 'Veal sausage', 70, `W224000 W224032`),
  g('Landjäger', 'Landjäger', 50, `W191000`),
  g('Scheibe', 'Slice', 15, `U681700 U682700 U605700`),
  g('Filet', 'Fillet', 150, `V416100 T410100`),
  g('Filet', 'Fillet', 120, `V416132 V416162 V416172 V416182 V4A6162 V4A6172 V4A6182 T410062 T410072
    T410082`),
  g('Schnitzel', 'Cutlet', 150, `V486100 U541100 U543100 U342100`),
  g('Schnitzel', 'Cutlet', 120, `U541082 U543182 U342182 V486162 V486182`),
  g('Steak', 'Steak', 200, `U131100`),
  g('Steak', 'Steak', 160, `U131182`),
  g('Filetsteak', 'Fillet steak', 180, `U216100`),
  g('Filetsteak', 'Fillet steak', 150, `U216182`),
  g('Frikadelle', 'Meatball', 80, `U051162 U051182 U051172 U013162 U013182 U025162 U025182`),
  g('Hacksteak', 'Beef patty', 120, `U063100 U063162 U063182`),
  g('Fischstäbchen', 'Fish finger', 28, `T930100`),
  g('Scheibe', 'Slice', 25, `T410600`),
  g('Dose abgetropft', 'Tin, drained', 110, `T121902 T121702`),
  g('Garnele', 'Prawn', 10, `T753132 T753232`),
  g('Garnele', 'Prawn', 12, `T753100 T753200`),
  // drinks
  g('Tasse', 'Cup', 150, `N410100 N410200 N410600 N414000 N415000 N416000 N420100 N4A0000 N4A1000
    N4A2000`),
  g('Tasse', 'Cup', 200, `N630000 N610100 N601000 N611000 N710000 N720100 N721000`),
  g('Glas 0,3 l', 'Glass 0.3 l', 300, `P163000 P163100 P163110 P197000`),
  g('Glas', 'Glass', 150, `P210000 P220000 P253000 P2A3000`),
];

/** BLS code -> typical piece. */
export const DEFAULT_PIECES: ReadonlyMap<string, DefaultPiece> = new Map(GROUPS.flat());

/** The typical piece of a BLS food, or null where none is known. */
export const defaultPiece = (blsCode: string | null | undefined): DefaultPiece | null => (blsCode ? DEFAULT_PIECES.get(blsCode) ?? null : null);

/** The piece as the API shows it: `label` (German), `label_en`, and `source: 'default'` says it is a rule of thumb, not a person's own piece. */
export interface DefaultPieceOut { label: string; label_en: string; grams: number; source: 'default' }
export function defaultPieceOut(blsCode: string | null | undefined): DefaultPieceOut | null {
  const p = defaultPiece(blsCode);
  return p ? { label: p.label_de, label_en: p.label_en, grams: p.grams, source: 'default' } : null;
}

/** How often a code was listed: the map keeps only the last one, a test wants none twice. */
export const defaultPieceListed = (): number => GROUPS.reduce((n, list) => n + list.length, 0);
