/* gaffel. — shared data, per-week state and motion for all screens */
// recipe draft contract (filled by the household's model, never authored here)
// { servings: number, ingredients: [{ n: string, q: number, u: string, key: string|null }],
//   steps: [{ t: string, d: string, timerSec: number }], tips: string[], allergens: string[],
//   removed: [{ n: string, allergen: string }] }
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('js');

  var RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var fmt = function (n) { return n.toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var diff = function (n) { return (n < 0 ? '−' : '+') + fmt(Math.abs(n)) + ' kr'; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var round2 = function (n) { return Math.round(n * 100) / 100; };

  /* ───────── Data (from the briefs; alternatives and line items are demo content) ───────── */
  var STORES = {
    lidl: { name: 'Lidl', full: 'Lidl Silkeborg' },
    rema: { name: 'REMA 1000', full: 'REMA 1000' },
    kombi: { name: 'Kombi', full: 'Lidl + REMA 1000' }
  };
  /* the stores whose weekly flyers gaffel can read */
  var FLYERS = {
    lidl: { name: 'Lidl Silkeborg', short: 'Lidl', live: true, count: 42 },
    rema: { name: 'REMA 1000', short: 'REMA 1000', live: true, count: 28 },
    netto: { name: 'Netto Borgergade', short: 'Netto', live: false, day: 'søndag', count: 0 }
  };
  /* `today` is the prototype's clock for each week */
  var WEEKS = {
    45: { range: '2.–8. nov', today: '2026-11-03' },
    46: { range: '9.–15. nov', today: '2026-11-09' },
    47: { range: '16.–22. nov', today: '2026-11-16' }
  };
  var WEEK_NOS = [45, 46, 47];
  var DAYS = [['man', 'Man'], ['tir', 'Tir'], ['ons', 'Ons'], ['tor', 'Tor'], ['fre', 'Fre'], ['lor', 'Lør'], ['son', 'Søn']];
  var STATUS = { 'new': 'ikke startet', draft: 'kladde', locked: 'låst' };
  var KID = 'Laves mild og skæres i børnevenlige stykker.';
  var DISHES = [
    { id: 1, day: 'Man', dayFull: 'Mandag', cap: 'M', accent: 'sage', base: { lidl: 32.40, rema: 38.95, kombi: 31.40 }, opts: [
      { name: 'Kartoffel-porre-suppe med sprøde bacontern & purløg', kid: 'Suppen blendes mild; bacontern serveres ved siden af.', d: [0, 0] },
      { name: 'Blomkålssuppe med brunet smør & ristede hasselnødder', kid: KID, d: [2.50, 1.90] },
      { name: 'Gulerodssuppe med ingefær & sprødt rugbrød', kid: KID, d: [-4.10, -3.60] },
      { name: 'Jordskokkesuppe med æble & sprød bacon', kid: KID, d: [8.20, 9.40] } ] },
    { id: 2, day: 'Tir', dayFull: 'Tirsdag', cap: 'T', accent: 'ochre', base: { lidl: 54.75, rema: 63.20, kombi: 52.10 }, opts: [
      { name: 'Friske vietnamesiske forårsruller med kylling, mango & peanutdip', kid: 'Dippen laves uden chili; rullerne skæres i tre stykker.', d: [0, 0] },
      { name: 'Rispapirruller med rejer, agurk & lime-dip', kid: KID, d: [8.20, 7.10] },
      { name: 'Lune fladbrød med kylling, mangosalsa & yoghurt', kid: KID, d: [-4.10, -5.25] },
      { name: 'Nudelsalat med kylling, mango & peanuts', kid: KID, d: [1.75, 2.30] } ] },
    /* the offer date belongs to the day, not to whichever variant is picked */
    { id: 3, day: 'Tor', dayFull: 'Torsdag', cap: 'T', accent: 'terra', offerFrom: '2026-11-05', offerText: 'Tilbud fra tors 5/11', base: { lidl: 58.95, rema: 69.90, kombi: 55.95 }, opts: [
      { name: 'Ovnbagt hel kylling med rosmarin-kartofler & sprød hvidkålssalat', kid: 'Kyllingen pilles fra benet og skæres i små stykker.', d: [0, 0] },
      { name: 'Ovnbagte kyllingelår med citron-kartofler & spidskål', kid: KID, d: [-4.10, -2.95] },
      { name: 'Hel kylling i gryde med rodfrugter & persille', kid: KID, d: [2.50, 3.80] },
      { name: 'Sprængt nakkefilet med rosmarin-kartofler & hvidkål', kid: KID, d: [8.20, 6.45] } ] },
    { id: 4, day: 'Fre', dayFull: 'Fredag', cap: 'F', accent: 'blue', base: { lidl: 52.25, rema: 62.75, kombi: 50.45 }, opts: [
      { name: 'Kremet pastapande med salsiccia-kødboller, rød peberfrugt & Grana Padano', kid: 'Kødbollerne halveres; Sommers portion krydres ikke ekstra.', d: [0, 0] },
      { name: 'Pastapande med linser, rød peberfrugt & Grana Padano', kid: KID, d: [-4.10, -4.85] },
      { name: 'Rigatoni med salsiccia, fennikel & tomat', kid: KID, d: [2.50, 1.60] },
      { name: 'Cremet orzotto med salsiccia & spinat', kid: KID, d: [8.20, 9.90] } ] }
  ];
  /* 14 items: lidl sum 198,35 · rema sum 234,80 · kombi (cheapest of each) 189,90 */
  var ITEMS = [
    { id: 'kartofler', name: 'Kartofler', qty: '2 kg', dept: 'groent', lidl: 12.95, rema: 16.95, use: [1, 3], tag: 'PRISBOG' },
    { id: 'porrer', name: 'Porrer', qty: '3 stk', dept: 'groent', lidl: 9.95, rema: 8.95, use: [1], tag: 'AVISTILBUD' },
    { id: 'mango', name: 'Mango', qty: '1 stk', dept: 'groent', lidl: 8.00, rema: 5.35, use: [2], tag: 'AVISTILBUD' },
    { id: 'purloeg', name: 'Purløg', qty: '1 bundt', dept: 'groent', lidl: 5.95, rema: 9.95, use: [1], tag: '' },
    { id: 'hvidkaal', name: 'Hvidkål', qty: '½ hoved', dept: 'groent', lidl: 4.95, rema: 6.95, use: [3], tag: '' },
    { id: 'peber', name: 'Rød peberfrugt', qty: '1 stk', dept: 'groent', lidl: 4.00, rema: 5.75, use: [4], tag: '' },
    { id: 'rosmarin', name: 'Rosmarin', qty: '1 potte', dept: 'groent', lidl: 3.50, rema: 5.00, use: [3], tag: '' },
    { id: 'gulerod', name: 'Gulerødder', qty: '500 g', dept: 'groent', lidl: 3.50, rema: 5.00, use: [2], tag: '' },
    { id: 'kylling', name: 'Hel kylling', qty: '1,4 kg', dept: 'koed', lidl: 39.95, rema: 36.95, use: [3], tag: 'AVISTILBUD' },
    { id: 'bryst', name: 'Kyllingebryst', qty: '400 g', dept: 'koed', lidl: 29.95, rema: 42.95, use: [2], tag: '' },
    { id: 'salsiccia', name: 'Salsiccia', qty: '400 g', dept: 'koed', lidl: 27.95, rema: 36.95, use: [4], tag: 'AVISTILBUD' },
    { id: 'bacon', name: 'Bacon i tern', qty: '200 g', dept: 'koed', lidl: 11.95, rema: 16.95, use: [1], tag: 'PRISBOG' },
    { id: 'floede', name: 'Piskefløde', qty: '½ l', dept: 'mejeri', lidl: 12.80, rema: 15.95, use: [1, 4], tag: 'PRISBOG' },
    { id: 'grana', name: 'Grana Padano', qty: '150 g', dept: 'mejeri', lidl: 22.95, rema: 21.15, use: [4], tag: 'PRISBOG' }
  ];
  var DEPTS = { groent: 'Grønt', koed: 'Kød & Fjerkræ', mejeri: 'Mejeri' };
  var PANTRY = ['Olivenolie', 'Rispapir', 'Pasta', 'Hvidløg', 'Peanutbutter', 'Salt & peber'];
  var CHECKED0 = ['kartofler', 'porrer', 'mango', 'kylling', 'bryst', 'salsiccia', 'bacon', 'floede', 'grana'];
  function itemById(id) {
    if (!id) return null;
    for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].id === id) return ITEMS[i];
    return null;
  }
  /* mid-week flyer: REMA price drops on three items, one per dish — 8,45 + 7,90 + 5,75 = 22,10 */
  var NEWS = { store: 'rema', sum: 22.10, drops: { bryst: 8.45, kylling: 7.90, salsiccia: 5.75 } };

  /* ───────── Opskriftsbanken: 48 retter + egne retter ─────────
     The four week slots in DISHES keep their own prices, so the demo week still sums to
     198,35 / 234,80 / 189,90. A recipe picked onto a day is a `state.recipe` override. */
  var SEASON_ALL = ['forar', 'sommer', 'efteraar', 'vinter'];
  var SEASONS = { forar: 'Forår', sommer: 'Sommer', efteraar: 'Efterår', vinter: 'Vinter' };
  var CATS = { 'suppe': 'Suppe', 'salat': 'Salat', 'gryde': 'Gryde', 'kød': 'Kød', 'fisk': 'Fisk', 'vegetar': 'Vegetar', 'pasta': 'Pasta', 'burger': 'Burger', 'pizza': 'Pizza', 'bradret': 'Fladbrød' };
  var CAT_ORDER = ['suppe', 'salat', 'gryde', 'kød', 'fisk', 'vegetar', 'pasta', 'burger', 'pizza', 'bradret'];
  var PROTEINS = { 'oksekød': 'Oksekød', 'svinekød': 'Svinekød', 'kylling': 'Fjerkræ', 'fisk': 'Fisk', 'æg': 'Æg', 'bønner': 'Bønner', 'ingen': 'Ingen' };
  var CUISINES = { dansk: 'Dansk', italiensk: 'Italiensk', asiatisk: 'Asiatisk', mexicansk: 'Mexicansk', indisk: 'Indisk' };
  var DIFFS = { 'let': 'Let', 'mellem': 'Mellem', 'svær': 'Svær' };
  /* price helper: kombi is the cheaper of the two, minus the flyer difference the demo assumes */
  var B = function (l, r) { return { lidl: l, rema: r, kombi: round2(Math.min(l, r) - 1.75) }; };
  var RECIPES = [
    { id: 'r-kartoffelsuppe', name: 'Kartoffel-porre-suppe med sprøde bacontern & purløg', cat: 'suppe', protein: 'svinekød', cuisine: 'dansk', minutes: 35, difficulty: 'let', season: ['efteraar', 'vinter'], servings: 4, kid: 'Suppen blendes mild; bacontern serveres ved siden af.', offers: ['kartofler', 'porrer', 'bacon'], base: B(32.40, 38.95) },
    { id: 'r-blomkaalssuppe', name: 'Blomkålssuppe med brunet smør & ristede hasselnødder', cat: 'suppe', protein: 'ingen', cuisine: 'dansk', minutes: 30, difficulty: 'let', season: ['efteraar', 'vinter'], servings: 4, kid: 'Nødderne vendes i en skål ved siden af, så børnene kan vælge dem fra.', offers: ['floede'], base: B(30.50, 35.20) },
    { id: 'r-gulerodssuppe', name: 'Gulerodssuppe med ingefær & sprødt rugbrød', cat: 'suppe', protein: 'ingen', cuisine: 'dansk', minutes: 28, difficulty: 'let', season: ['forar', 'efteraar'], servings: 4, kid: 'Ingefæren skæres ned til en tredjedel i børneportionen.', offers: ['gulerod'], base: B(28.90, 33.40) },
    { id: 'r-jordskokkesuppe', name: 'Jordskokkesuppe med æble & sprød bacon', cat: 'suppe', protein: 'svinekød', cuisine: 'dansk', minutes: 40, difficulty: 'mellem', season: ['vinter'], servings: 4, kid: 'Skrælles godt og blendes helt glat, så barnet ikke møder fibre.', offers: ['bacon'], base: B(38.60, 44.10) },
    { id: 'r-tomatasuppe', name: 'Tomatasuppe med basilikum & grillede ostemadder', cat: 'suppe', protein: 'ingen', cuisine: 'italiensk', minutes: 25, difficulty: 'let', season: ['sommer', 'efteraar'], servings: 4, kid: 'Serveres lunken med ostemadderne skåret i stave.', offers: ['peber'], base: B(27.40, 31.80) },
    { id: 'r-kyllingesalat', name: 'Frisk kyllingesalat med koriander, mango & peanuts', cat: 'salat', protein: 'kylling', cuisine: 'asiatisk', minutes: 25, difficulty: 'let', season: ['forar', 'sommer'], servings: 4, kid: 'Salaten blandes uden chili, og peanuts gives som tilbehør.', offers: ['mango', 'bryst'], base: B(48.20, 55.60) },
    { id: 'r-forarsruller', name: 'Friske forårsruller med kylling, mango & peanutdip', cat: 'salat', protein: 'kylling', cuisine: 'asiatisk', minutes: 35, difficulty: 'mellem', season: ['forar', 'sommer'], servings: 4, kid: 'Dippen laves uden chili; rullerne skæres i tre stykker.', offers: ['mango', 'bryst', 'gulerod'], base: B(54.75, 63.20) },
    { id: 'r-tomatsalat', name: 'Tomat- og mozzarellasalat med basilikum', cat: 'salat', protein: 'ingen', cuisine: 'italiensk', minutes: 15, difficulty: 'let', season: ['sommer'], servings: 4, kid: 'Serveres med et stykke brød ved siden af, så det mætter.', offers: ['peber'], base: B(34.60, 39.90) },
    { id: 'r-linsesalat', name: 'Linsesalat med rødbede, feta & ristede kerner', cat: 'salat', protein: 'bønner', cuisine: 'dansk', minutes: 25, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Rødbeden skæres i små tern, så den ikke dominerer.', offers: [], base: B(31.20, 36.40) },
    { id: 'r-rejecocktail', name: 'Rejecocktail med avocado, citron & rugbrød', cat: 'salat', protein: 'fisk', cuisine: 'dansk', minutes: 20, difficulty: 'let', season: ['sommer', 'efteraar'], servings: 2, kid: 'Anrettes adskilt, så dressingen kan vælges til eller fra.', offers: [], base: B(52.30, 58.70) },
    { id: 'r-biksemad', name: 'Biksemad med ristede kartofler & spejlæg', cat: 'gryde', protein: 'æg', cuisine: 'dansk', minutes: 30, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Ægget steges fast og lægges ovenpå, ikke rørt ind.', offers: ['kartofler', 'bacon'], base: B(36.40, 42.10) },
    { id: 'r-kyllingegryde', name: 'Kyllingegryde med paprika, fløde & ris', cat: 'gryde', protein: 'kylling', cuisine: 'dansk', minutes: 45, difficulty: 'mellem', season: ['efteraar', 'vinter'], servings: 4, kid: 'Paprikaen vælges mild, og gryden koges uden chili.', offers: ['kylling', 'floede'], base: B(56.80, 64.20) },
    { id: 'r-chili', name: 'Chili con carne med kidneybønner & ris', cat: 'gryde', protein: 'oksekød', cuisine: 'mexicansk', minutes: 50, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'En mild portion tages fra, før krydderierne kommer i.', offers: ['peber'], base: B(49.90, 56.30) },
    { id: 'r-daal', name: 'Daal med røde linser, ingefær & naan', cat: 'gryde', protein: 'bønner', cuisine: 'indisk', minutes: 35, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Naan brækkes i stykker, og daalen serveres uden chili.', offers: ['gulerod'], base: B(33.70, 38.20) },
    { id: 'r-fiskegryde', name: 'Fiskegryde med fennikel, tomat & kartofler', cat: 'gryde', protein: 'fisk', cuisine: 'italiensk', minutes: 40, difficulty: 'mellem', season: ['forar', 'sommer'], servings: 4, kid: 'Fisken vendes i små stykker, så den er nem at spise med ske.', offers: ['kartofler'], base: B(58.40, 65.10) },
    { id: 'r-andebryst', name: 'Stegt andebryst med rødkål & brunede kartofler', cat: 'kød', protein: 'kylling', cuisine: 'dansk', minutes: 45, difficulty: 'mellem', season: ['efteraar', 'vinter'], servings: 4, kid: 'Skæres i tynde skiver; kartoflerne laves uden sukker til barnet.', offers: ['kartofler'], base: B(66.40, 72.90) },
    { id: 'r-ovnkylling', name: 'Ovnbagt hel kylling med rosmarin-kartofler & sprød hvidkålssalat', cat: 'kød', protein: 'kylling', cuisine: 'dansk', minutes: 60, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Kyllingen pilles fra benet og skæres i små stykker.', offers: ['kylling', 'kartofler', 'hvidkaal', 'rosmarin'], base: B(58.95, 69.90) },
    { id: 'r-nakkefilet', name: 'Sprængt nakkefilet med rosmarin-kartofler & hvidkål', cat: 'kød', protein: 'svinekød', cuisine: 'dansk', minutes: 70, difficulty: 'svær', season: ['efteraar', 'vinter'], servings: 4, kid: 'Kødet trækkes fra hinanden i små stykker og serveres uden sennep.', offers: ['kartofler', 'hvidkaal', 'rosmarin'], base: B(62.10, 70.40) },
    { id: 'r-boef', name: 'Bøf med bløde løg, pebersovs & ovnkartofler', cat: 'kød', protein: 'oksekød', cuisine: 'dansk', minutes: 35, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Bøffen skæres i strimler, og sovsen serveres ved siden af.', offers: ['kartofler'], base: B(64.80, 71.90) },
    { id: 'r-koteletter', name: 'Koteletter i fad med æbler, løg & kartoffelmos', cat: 'kød', protein: 'svinekød', cuisine: 'dansk', minutes: 55, difficulty: 'let', season: ['efteraar', 'vinter'], servings: 4, kid: 'Mosen laves uden smørklat, så den er mild.', offers: ['kartofler'], base: B(52.60, 59.30) },
    { id: 'r-fiskefrikadeller', name: 'Fiskefrikadeller med remoulade & aftensmænd', cat: 'fisk', protein: 'fisk', cuisine: 'dansk', minutes: 40, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Frikadellerne laves små, og remouladen kommer i en skål ved siden af.', offers: ['kartofler'], base: B(47.80, 54.20) },
    { id: 'r-laks', name: 'Ovnbagt laks med citron, asparges & nye kartofler', cat: 'fisk', protein: 'fisk', cuisine: 'dansk', minutes: 30, difficulty: 'let', season: ['forar', 'sommer'], servings: 4, kid: 'Laksen deles i små stykker, og citronen serveres separat.', offers: ['kartofler'], base: B(64.20, 70.80) },
    { id: 'r-fisketern', name: 'Fisketern i pande med kartofler, ærter & persille', cat: 'fisk', protein: 'fisk', cuisine: 'dansk', minutes: 30, difficulty: 'let', season: ['forar', 'sommer'], servings: 4, kid: 'Ærterne blandes i efter fisken, så de kan sorteres fra.', offers: ['kartofler'], base: B(55.40, 61.10) },
    { id: 'r-fisketacos', name: 'Fisketacos med rødkål, lime & yoghurt', cat: 'fisk', protein: 'fisk', cuisine: 'mexicansk', minutes: 35, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Fisken fyldes i bløde tortillas, og limen kommer på bordet.', offers: ['hvidkaal'], base: B(51.70, 58.90) },
    { id: 'r-makrel', name: 'Røget makrel i fad med kartoffel, løg & rugbrød', cat: 'fisk', protein: 'fisk', cuisine: 'dansk', minutes: 30, difficulty: 'let', season: ['efteraar', 'vinter'], servings: 4, kid: 'Makrellen smuldres, så benene kan ses og fjernes.', offers: ['kartofler'], base: B(42.30, 48.60) },
    { id: 'r-linsecurry', name: 'Linsecurry med kokosmælk & ris', cat: 'vegetar', protein: 'bønner', cuisine: 'indisk', minutes: 35, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'En portion tages fra, før chilien kommer i.', offers: ['gulerod'], base: B(34.90, 40.20) },
    { id: 'r-groentsagswok', name: 'Grøntsagswok med tofu, ingefær & nudler', cat: 'vegetar', protein: 'bønner', cuisine: 'asiatisk', minutes: 25, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Tofuen steges fast, så den ikke smuldrer i børneportionen.', offers: ['gulerod', 'peber'], base: B(38.40, 44.70) },
    { id: 'r-vegetarlasagne', name: 'Vegetarlasagne med squash, spinat & béchamel', cat: 'vegetar', protein: 'ingen', cuisine: 'italiensk', minutes: 60, difficulty: 'mellem', season: ['efteraar', 'vinter'], servings: 4, kid: 'Skæres i firkanter, så den er nem at spise med gaflen.', offers: ['floede', 'grana'], base: B(45.60, 51.90) },
    { id: 'r-falafel', name: 'Falafel med hummus, syltet rødløg & fladbrød', cat: 'vegetar', protein: 'bønner', cuisine: 'indisk', minutes: 35, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Falafelen halveres, og løget lægges ved siden af.', offers: ['gulerod'], base: B(36.20, 41.80) },
    { id: 'r-gratin', name: 'Blomkålsgratin med kartoffel, æg & krydderurter', cat: 'vegetar', protein: 'æg', cuisine: 'dansk', minutes: 45, difficulty: 'let', season: ['efteraar', 'vinter'], servings: 4, kid: 'Gratinen køles to minutter, så den ikke brænder.', offers: ['floede', 'kartofler'], base: B(36.80, 42.40) },
    { id: 'r-rigatoni', name: 'Rigatoni med kødsovs & parmesan', cat: 'pasta', protein: 'oksekød', cuisine: 'italiensk', minutes: 40, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Sovsen laves mild, og parmesanen rives over ved bordet.', offers: ['peber', 'grana'], base: B(46.90, 53.40) },
    { id: 'r-salsicciapasta', name: 'Kremet pastapande med salsiccia-kødboller, rød peberfrugt & Grana Padano', cat: 'pasta', protein: 'svinekød', cuisine: 'italiensk', minutes: 35, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Kødbollerne halveres; Sommers portion krydres ikke ekstra.', offers: ['salsiccia', 'peber', 'grana', 'floede'], base: B(52.25, 62.75) },
    { id: 'r-pestopasta', name: 'Pasta med grøn pesto, ærter & citron', cat: 'pasta', protein: 'ingen', cuisine: 'italiensk', minutes: 20, difficulty: 'let', season: ['forar', 'sommer'], servings: 4, kid: 'Pestoen røres i lidt ad gangen, så smagen ikke bliver for kraftig.', offers: ['grana'], base: B(33.20, 38.60) },
    { id: 'r-lasagne', name: 'Lasagne med oksekød, tomat & béchamel', cat: 'pasta', protein: 'oksekød', cuisine: 'italiensk', minutes: 70, difficulty: 'svær', season: ['efteraar', 'vinter'], servings: 4, kid: 'Skæres i små stykker og køles lidt før servering.', offers: ['floede', 'grana'], base: B(58.30, 65.70) },
    { id: 'r-pastabage', name: 'Pastabage med squash, fløde & ost', cat: 'pasta', protein: 'ingen', cuisine: 'italiensk', minutes: 45, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Osten kommes på efter bagningen i børneportionen.', offers: ['floede', 'grana'], base: B(39.70, 45.10) },
    { id: 'r-boerneburger', name: 'Børneburger med rødbedesalat & sprøde kartofler', cat: 'burger', protein: 'svinekød', cuisine: 'dansk', minutes: 35, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Burgere serveres i børnevenlige stykker; salaten mild.', offers: ['bacon', 'gulerod', 'kartofler'], base: B(46.00, 54.00) },
    { id: 'r-okseburger', name: 'Dobbelt okseburger med cheddar, syltet agurk & fritter', cat: 'burger', protein: 'oksekød', cuisine: 'dansk', minutes: 30, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Den ene bøf kan udelades, så burgeren bliver barnevenlig.', offers: ['kartofler'], base: B(62.40, 69.80) },
    { id: 'r-kyllingeburger', name: 'Kyllingeburger med coleslaw & mild chili-mayo', cat: 'burger', protein: 'kylling', cuisine: 'dansk', minutes: 30, difficulty: 'let', season: ['forar', 'sommer'], servings: 4, kid: 'Mayoen laves uden chili til børneportionen.', offers: ['bryst', 'hvidkaal'], base: B(51.30, 58.20) },
    { id: 'r-falafelburger', name: 'Falafelburger med hummus, tomat & rugbrød', cat: 'burger', protein: 'bønner', cuisine: 'indisk', minutes: 30, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Serveres åben, så barnet selv kan lægge på.', offers: ['peber'], base: B(41.50, 47.90) },
    { id: 'r-pizzafredag', name: 'Pizza fredag med peberfrugt & mozzarella', cat: 'pizza', protein: 'ingen', cuisine: 'italiensk', minutes: 40, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Børnehalvdelen får kun ost og peberfrugt.', offers: ['peber', 'grana'], base: B(44.80, 51.20) },
    { id: 'r-pizzasalsiccia', name: 'Pizza med salsiccia, fennikel & mozzarella', cat: 'pizza', protein: 'svinekød', cuisine: 'italiensk', minutes: 45, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Salsicciaen smuldres groft, så den er nem at fjerne.', offers: ['salsiccia', 'grana'], base: B(53.60, 60.10) },
    { id: 'r-pizzakylling', name: 'Pizza med kylling, rødløg & barbecue', cat: 'pizza', protein: 'kylling', cuisine: 'dansk', minutes: 45, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Barbecuesaucen lægges i en stribe, ikke over hele pizzaen.', offers: ['bryst'], base: B(55.20, 62.40) },
    { id: 'r-pizzavegetar', name: 'Pizza med grønt, oliven & mozzarella', cat: 'pizza', protein: 'ingen', cuisine: 'italiensk', minutes: 40, difficulty: 'let', season: ['sommer', 'efteraar'], servings: 4, kid: 'Oliven serveres i en skål ved siden af.', offers: ['peber', 'grana'], base: B(42.90, 48.30) },
    { id: 'r-fladbroed', name: 'Fladbrød med falafel, hummus & syltet rødløg', cat: 'bradret', protein: 'bønner', cuisine: 'indisk', minutes: 30, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Fyldet lægges på bordet, så barnet selv samler sit fladbrød.', offers: ['gulerod'], base: B(35.60, 41.20) },
    { id: 'r-wraps', name: 'Kyllingewraps med spidskål, mango & yoghurt', cat: 'bradret', protein: 'kylling', cuisine: 'mexicansk', minutes: 25, difficulty: 'let', season: ['forar', 'sommer'], servings: 4, kid: 'Wrappen rulles stramt og skæres i to stykker.', offers: ['mango', 'bryst'], base: B(43.40, 49.80) },
    { id: 'r-pita', name: 'Pita med krydret oksekød, tomat & mynte-yoghurt', cat: 'bradret', protein: 'oksekød', cuisine: 'indisk', minutes: 35, difficulty: 'mellem', season: SEASON_ALL, servings: 4, kid: 'Kødet krydres let, og yoghurten kommer i en skål ved siden af.', offers: ['peber'], base: B(49.20, 55.60) },
    { id: 'r-quesadillas', name: 'Quesadillas med bønner, majs & cheddar', cat: 'bradret', protein: 'bønner', cuisine: 'mexicansk', minutes: 25, difficulty: 'let', season: SEASON_ALL, servings: 4, kid: 'Skæres i trekanter, så de er nemme at holde.', offers: ['grana'], base: B(37.90, 43.50) },
    { id: 'r-rugbroedsmad', name: 'Rugbrødsmadder med æg, rejer & avocado', cat: 'bradret', protein: 'æg', cuisine: 'dansk', minutes: 15, difficulty: 'let', season: SEASON_ALL, servings: 2, kid: 'Rejerne lægges på de voksnes madder, æg på børnenes.', offers: [], base: B(39.40, 45.80) }
  ];
  /* which recipe each week slot stands for when nothing is picked onto it */
  var SLOT_RECIPE = { 1: 'r-kartoffelsuppe', 2: 'r-forarsruller', 3: 'r-ovnkylling', 4: 'r-salsicciapasta' };
  DISHES.forEach(function (d) { d.key = d.day.toLowerCase(); d.def = SLOT_RECIPE[d.id]; });
  /* method is derived from the category so the balance rule can vary cooking style */
  var METHOD = { 'suppe': 'gryde', 'gryde': 'gryde', 'kød': 'ovn', 'fisk': 'pande', 'pasta': 'pande', 'vegetar': 'pande', 'salat': 'kold', 'burger': 'pande', 'pizza': 'ovn', 'bradret': 'pande' };
  var OWN_KEY = 'gaffel-egne-reter';

  /* ───────── Storage (localStorage when available, memory otherwise) ───────── */
  var mem = {};
  function read(key) {
    var raw = null;
    try { raw = window.localStorage.getItem(key); } catch (e) { raw = null; }
    if (raw == null) raw = mem[key];
    if (raw == null) return null;
    try { return JSON.parse(raw); } catch (e2) { return null; }
  }
  function write(key, val) {
    var raw = JSON.stringify(val); mem[key] = raw;
    try { window.localStorage.setItem(key, raw); } catch (e) { /* in-memory only */ }
  }
  function drop(key) { delete mem[key]; try { window.localStorage.removeItem(key); } catch (e) { /* nothing stored */ } }

  /* ───────── Setup (household, postcode, stores, AI engine) ───────── */
  var SETUP_KEY = 'gaffel-setup-v1';
  function setup0() {
    return { adults: 2, kids: 1, kidName: 'Sommer', filters: ['Mild krydring', 'Børnevenlige stykker'], zip: '8600',
      shops: ['Lidl Silkeborg', 'REMA 1000', 'Netto Borgergade'], ai: 'Gemini Flash', weekStores: null,
      protein: 'ingen præference', avoid: [], allergens: [] };
  }
  var setup = setup0();
  (function () {
    var s = read(SETUP_KEY);
    if (s && typeof s === 'object') Object.keys(setup).forEach(function (k) { if (s[k] != null) setup[k] = s[k]; });
  })();
  function saveSetup(patch) {
    Object.keys(patch || {}).forEach(function (k) { setup[k] = patch[k]; });
    write(SETUP_KEY, setup); paint();
  }
  function household() {
    var t = setup.adults + (setup.adults === 1 ? ' voksen' : ' voksne');
    if (setup.kids === 1 && setup.kidName) t += ' + ' + setup.kidName;
    else if (setup.kids) t += ' + ' + setup.kids + (setup.kids === 1 ? ' barn' : ' børn');
    return t;
  }
  function defaultStores() {
    if (setup.weekStores && setup.weekStores.length) return setup.weekStores.slice();
    var keys = Object.keys(FLYERS).filter(function (k) { return setup.shops.indexOf(FLYERS[k].name) !== -1; });
    return keys.length ? keys : Object.keys(FLYERS);
  }

  /* ───────── State, one record per week: gaffel-uge-<nr>-v1 ───────── */
  var CUR_KEY = 'gaffel-aktiv-uge';
  function keyOf(week) { return 'gaffel-uge-' + week + '-v1'; }
  function offersFor() {
    var o = {};
    Object.keys(FLYERS).forEach(function (k) { o[k] = { live: FLYERS[k].live, day: FLYERS[k].day || '', count: FLYERS[k].count }; });
    return o;
  }
  /* a fresh week is empty: nothing picked up from a flyer, nothing locked */
  function fresh(week) {
    return { week: week, weekStatus: 'new', days: ['man', 'tir', 'tor', 'fre'], stores: defaultStores(), offers: offersFor(),
      store: 'lidl', pick: { 1: 0, 2: 0, 3: 0, 4: 0 }, recipe: {}, lock: {}, kept: {}, checked: [], extra: [], news: '' };
  }
  /* week 45 is the running demo week from the first brief */
  var SEED = {
    45: function (s) { s.weekStatus = 'draft'; s.lock = { 1: 'Nanna', 2: 'Nanna' }; s.checked = CHECKED0.slice(); s.news = 'pending'; return s; }
  };
  function load(week) {
    var f = fresh(week), saved = read(keyOf(week));
    if (saved && saved.pick && saved.lock && STORES[saved.store] && STATUS[saved.weekStatus]) {
      Object.keys(f).forEach(function (k) { if (saved[k] != null) f[k] = saved[k]; });
      f.week = week;
      return f;
    }
    return SEED[week] ? SEED[week](f) : f;
  }
  var curWeek = Number(read(CUR_KEY));
  if (!WEEKS[curWeek]) curWeek = WEEK_NOS[0];
  var state = load(curWeek);
  function save() { write(keyOf(state.week), state); write(CUR_KEY, state.week); }
  function isNew() { return state.weekStatus === 'new'; }
  function weekStatusOf(n) { return n === state.week ? state.weekStatus : load(n).weekStatus; }

  /* ───────── Prices ───────── */
  function dish(id) { return DISHES[id - 1]; }
  function opt(d) { return d.opts[state.pick[d.id] || 0]; }
  function newsOn() { return state.news === 'done'; }
  function remaOf(it) { return round2(it.rema - (newsOn() && NEWS.drops[it.id] ? NEWS.drops[it.id] : 0)); }
  function itemPrice(it, store) {
    if (it.custom) return 0;
    if (store === 'kombi') return Math.min(it.lidl, remaOf(it));
    return store === 'rema' ? remaOf(it) : it.lidl;
  }
  function dishDrop(d, store) {
    if (!newsOn() || store === 'lidl') return 0;
    return round2(ITEMS.reduce(function (sum, it) {
      if (!NEWS.drops[it.id] || it.use.length !== 1 || it.use[0] !== d.id) return sum;
      return sum + (store === 'rema' ? it.rema - remaOf(it) : Math.min(it.lidl, it.rema) - Math.min(it.lidl, remaOf(it)));
    }, 0));
  }
  function priceOf(d, store, k) {
    var rid = state.recipe && state.recipe[d.key];
    if (rid) {
      var r = recipeById(rid);
      if (r) return round2(r.base[store]);
    }
    var o = d.opts[k == null ? (state.pick[d.id] || 0) : k];
    return round2(d.base[store] + (store === 'rema' ? o.d[1] : o.d[0]) - dishDrop(d, store));
  }
  function total(store) { return round2(DISHES.reduce(function (s, d) { return s + priceOf(d, store); }, 0)); }
  /* saving is always measured against REMA 1000, so it is zero when REMA is the chosen store */
  function saving() { return state.store === 'rema' ? 0 : round2(total('rema') - total(state.store)); }
  function savingLabel() { return state.store === 'rema' ? 'Du handler i REMA 1000' : 'Sparing mod REMA 1000'; }
  function savingNote() { return state.store === 'rema' ? 'REMA 1000 er valgt' : (state.store === 'kombi' ? 'ved at dele kurven' : 'ved at handle i Lidl'); }
  function lockedCount() { return DISHES.filter(function (d) { return !!state.lock[d.id]; }).length; }
  function priceAttrs(d) {
    return 'data-key="d' + d.id + '" data-price-lidl="' + priceOf(d, 'lidl') + '" data-price-rema="' + priceOf(d, 'rema') + '" data-price-kombi="' + priceOf(d, 'kombi') + '"';
  }
  function status(d) {
    var who = state.lock[d.id];
    if (who) return { tone: 'sage', text: 'Låst af ' + who };
    if (d.offerFrom && d.offerFrom > WEEKS[state.week].today) return { tone: 'ochre', text: d.offerText };
    return { tone: '', text: 'Åben' };
  }

  /* ───────── Opskriftsbanken: lookups, tilbud, balance, generator ───────── */
  function ownRecipes() { var a = read(OWN_KEY); return Array.isArray(a) ? a.filter(function (r) { return r && r.id && r.custom; }) : []; }
  function saveOwn(list) { write(OWN_KEY, list); }
  function deleteOwn(id) { saveOwn(ownRecipes().filter(function (r) { return r.id !== id; })); }
  function allRecipes() { return RECIPES.concat(ownRecipes()); }
  function recipeById(id) {
    if (!id) return null;
    var own = ownRecipes();
    for (var i = 0; i < own.length; i++) if (own[i].id === id) return own[i];
    for (var j = 0; j < RECIPES.length; j++) if (RECIPES[j].id === id) return RECIPES[j];
    return null;
  }
  function isVeg(r) { return !!r && (r.protein === 'ingen' || r.protein === 'bønner' || r.protein === 'æg'); }
  function dayRecipe(d) { return recipeById(state.recipe && state.recipe[d.key]) || recipeById(d.def); }
  function dayName(d) {
    var r = recipeById(state.recipe && state.recipe[d.key]);
    return r ? r.name : opt(d).name;
  }
  function weekRecipes() { return DISHES.map(dayRecipe); }
  /* an offer only counts while a flyer the week reads is live */
  function flyersLive() { return Object.keys(state.offers || {}).some(function (k) { return state.stores.indexOf(k) !== -1 && state.offers[k] && state.offers[k].live; }); }
  function offerMatches(r) {
    if (!r || !r.offers || !r.offers.length || !flyersLive()) return [];
    return r.offers.map(function (id) {
      for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].id === id) return ITEMS[i];
      return null;
    }).filter(function (it) { return it && (it.tag === 'AVISTILBUD' || it.tag === 'PRISBOG'); });
  }
  function saveOf(r) {
    return round2(offerMatches(r).reduce(function (sum, it) { return sum + Math.abs(it.lidl - it.rema); }, 0));
  }
  function kidFriendly(r) { return r.difficulty !== 'svær' && r.minutes <= 45; }

  var MAX_PROTEIN = 2, MAX_CAT = 2, MAX_CUISINE = 2, MAX_SUPPE = 1;
  function balanceOf(list) {
    var rows = (list || []).filter(Boolean);
    var p = {}, c = {}, cu = {}, veg = 0, koed = 0, fisk = 0, sup = 0, methodRun = [];
    rows.forEach(function (r) {
      if (isVeg(r)) veg++; else if (r.protein === 'fisk') fisk++; else koed++;
      p[r.protein] = (p[r.protein] || 0) + 1;
      c[r.cat] = (c[r.cat] || 0) + 1;
      cu[r.cuisine] = (cu[r.cuisine] || 0) + 1;
      if (r.cat === 'suppe') sup++;
      methodRun.push(METHOD[r.cat] || 'pande');
    });
    var breaks = [], notes = [];
    if (sup > MAX_SUPPE) breaks.push({ text: sup + ' supper i ugen', note: 'Højst én suppe om ugen holder variationen.' });
    Object.keys(p).forEach(function (k) {
      if (p[k] > MAX_PROTEIN) breaks.push({ text: p[k] + ' retter med ' + (PROTEINS[k] || k).toLowerCase(), note: 'Højst to retter med samme protein.' });
    });
    Object.keys(c).forEach(function (k) {
      if (c[k] > MAX_CAT) breaks.push({ text: c[k] + ' retter i ' + (CATS[k] || k).toLowerCase(), note: 'Højst to retter fra samme kategori.' });
    });
    Object.keys(cu).forEach(function (k) {
      if (cu[k] > MAX_CUISINE) breaks.push({ text: cu[k] + ' retter fra ' + (CUISINES[k] || k).toLowerCase(), note: 'Højst to retter fra samme køkken.' });
    });
    if (veg < 1) notes.push({ text: 'Ingen vegetarret endnu' });
    for (var i = 2; i < methodRun.length; i++) {
      if (methodRun[i] === methodRun[i - 1] && methodRun[i] === methodRun[i - 2] && methodRun[i] !== 'kold') {
        breaks.push({ text: '3 retter i træk på ' + (methodRun[i] === 'ovn' ? 'ovn' : 'gryde'), note: 'Varier metode: højst to ovn- eller gryderetter i træk.' });
        break;
      }
    }
    var parts = [];
    if (koed) parts.push(koed + ' kød');
    if (fisk) parts.push(fisk + ' fisk');
    if (veg) parts.push(veg + ' vegetar');
    return {
      ok: breaks.length === 0, koed: koed, fisk: fisk, veg: veg, sup: sup,
      text: parts.join(' · ') || 'Ingen retter endnu', breaks: breaks, notes: notes,
      note: breaks.length ? breaks[0].note : 'Ugen dækker kød, fisk og grønt.'
    };
  }
  /* breaks are warnings (ochre); missing vegetarian is a muted note, not a broken week */
  function balanceHtml(b) {
    if (!b.ok) {
      return '<p class="balance" data-tone="ochre">' +
        '<span class="balance__text">' + esc(b.text) + '</span>' +
        '<span class="balance__note">' + esc(b.note) + '</span></p>';
    }
    var notes = b.notes || [];
    if (notes.length) {
      return '<p class="balance" data-tone="muted">' + notes.map(function (n) {
        return '<span class="balance__text">' + esc(n.text) + '</span>' +
          (n.href ? '<span class="balance__sep" aria-hidden="true">·</span><a class="balance__act" href="' + esc(n.href) + '">' + esc(n.label) + '</a>' : '');
      }).join('') + '</p>';
    }
    return '<p class="balance" data-tone="sage"><span class="balance__text">' + esc(b.text) + '</span></p>';
  }

  function fitScore(r) {
    var cur = balanceOf(weekRecipes()), score = 0;
    if (isVeg(r) && cur.veg < 1) score += 2;
    var used = 0;
    weekRecipes().forEach(function (x) { if (x && x.cat === r.cat) used++; });
    if (used === 0) score += 1;
    if (r.cat === 'suppe' && cur.sup >= MAX_SUPPE) score -= 2;
    return score;
  }
  /* swap list: one suggestion per category, so a soup day is never met by four soups */
  function altsFor(d) {
    var now = priceOf(d, state.store), cur = dayRecipe(d);
    var pool = allRecipes().filter(function (r) { return r.id !== (cur && cur.id); });
    pool.sort(function (a, b) {
      var sa = saveOf(a), sb = saveOf(b);
      if (sb !== sa) return sb - sa;
      return a.name.localeCompare(b.name, 'da');
    });
    var out = [], seen = {};
    pool.forEach(function (r) {
      if (out.length >= 4 || seen[r.cat]) return;
      seen[r.cat] = 1; out.push(r);
    });
    pool.forEach(function (r) { if (out.length < 4 && out.indexOf(r) === -1) out.push(r); });
    return out.slice(0, 4).map(function (r) { return { recipe: r, delta: round2(r.base[state.store] - now), save: saveOf(r) }; });
  }
  function chooseRecipe(d, id) {
    var r = recipeById(id); if (!r) return null;
    if (id === d.def) delete state.recipe[d.key]; else state.recipe[d.key] = id;
    return r;
  }
  function resetRecipe(d) { delete state.recipe[d.key]; }
  /* one guard for every "put this recipe on that day" call: a locked day is never overwritten */
  function setDayRecipe(d, id) {
    if (!d) return { ok: false };
    var who = state.lock[d.id];
    if (who) return { ok: false, lockedBy: who, day: d };
    var r = chooseRecipe(d, id);
    if (!r) return { ok: false };
    commit();
    return { ok: true, recipe: r };
  }
  function lockedNote(d, who) {
    return d.dayFull + ' er låst af ' + who + ' — lås op på ugeoversigten først.';
  }

  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'aa')
      .replace(/[^a-z0-9 ]+/g, ' ');
  }
  function searchRecipes(q, chip) {
    var list = allRecipes(), nq = norm(q).trim();
    if (chip && chip !== 'alle') {
      if (chip === 'under30') list = list.filter(function (r) { return r.minutes < 30; });
      else if (chip === 'boernevenlig') list = list.filter(kidFriendly);
      else list = list.filter(function (r) { return r.cat === chip; });
    }
    if (nq) {
      var words = nq.split(/\s+/);
      list = list.filter(function (r) {
        var hay = norm(r.name + ' ' + r.cat + ' ' + r.protein + ' ' + r.cuisine + ' ' + r.kid);
        return words.every(function (w) { return hay.indexOf(w) !== -1; });
      });
    }
    return list.sort(function (a, b) {
      var sa = saveOf(a), sb = saveOf(b);
      if (sb !== sa) return sb - sa;
      var fa = fitScore(b), fb = fitScore(a);
      if (fa !== fb) return fa - fb;
      return a.name.localeCompare(b.name, 'da');
    });
  }

  function prefBonus(r) {
    var pref = setup.protein || 'ingen præference';
    if (pref === 'mere vegetar' && isVeg(r)) return 3;
    if (pref === 'mere fisk' && r.protein === 'fisk') return 3;
    if (pref === 'kun kød' && !isVeg(r)) return 1;
    return 0;
  }
  function avoided(r) {
    return (setup.avoid || []).some(function (a) { return a === r.cat || a === r.protein; });
  }
  /* generator: honour the balance rules, weight flyer matches highest, keep the week varied */
  function buildPlan(mode) {
    var pool = allRecipes().filter(function (r) { return !avoided(r); });
    if (setup.protein === 'kun kød') pool = pool.filter(function (r) { return !isVeg(r); });
    if (mode === 'avis') pool = pool.filter(function (r) { return offerMatches(r).length > 0; });
    if (pool.length < 4) return null;
    var counts = { p: {}, c: {}, cu: {}, veg: 0, sup: 0 }, used = {}, ids = [];
    function fits(r) {
      if (counts.sup + (r.cat === 'suppe' ? 1 : 0) > MAX_SUPPE) return false;
      if ((counts.p[r.protein] || 0) >= MAX_PROTEIN) return false;
      if ((counts.c[r.cat] || 0) >= MAX_CAT) return false;
      if ((counts.cu[r.cuisine] || 0) >= MAX_CUISINE) return false;
      return true;
    }
    function take(r) {
      counts.p[r.protein] = (counts.p[r.protein] || 0) + 1;
      counts.c[r.cat] = (counts.c[r.cat] || 0) + 1;
      counts.cu[r.cuisine] = (counts.cu[r.cuisine] || 0) + 1;
      if (r.cat === 'suppe') counts.sup++;
      if (isVeg(r)) counts.veg++;
      used[r.id] = 1; ids.push(r.id);
    }
    for (var slot = 0; slot < DISHES.length; slot++) {
      var needVeg = slot === DISHES.length - 1 && counts.veg === 0 && setup.protein !== 'kun kød';
      var cand = pool.filter(function (r) { return !used[r.id] && fits(r) && (!needVeg || isVeg(r)); });
      if (!cand.length) cand = pool.filter(function (r) { return !used[r.id] && (!needVeg || isVeg(r)); });
      if (!cand.length) break;
      cand.sort(function (a, b) {
        var sa = saveOf(a) * 10 + prefBonus(a) + (mode === 'overrask' ? Math.random() * 6 : 0);
        var sb = saveOf(b) * 10 + prefBonus(b) + (mode === 'overrask' ? Math.random() * 6 : 0);
        if (sb !== sa) return sb - sa;
        return a.name.localeCompare(b.name, 'da');
      });
      take(cand[0]);
    }
    return ids;
  }
  function applyPlan(ids) {
    if (!ids || !ids.length) return 0;
    var n = 0;
    DISHES.forEach(function (d, i) {
      if (!ids[i]) return;
      if (ids[i] === d.def) delete state.recipe[d.key]; else state.recipe[d.key] = ids[i];
      state.kept[d.id] = false; n++;
    });
    if (state.weekStatus === 'new') state.weekStatus = 'draft';
    commit();
    return n;
  }
  function planStats(ids) {
    var offers = 0;
    (ids || []).forEach(function (id) {
      var r = recipeById(id);
      if (r && offerMatches(r).length) offers++;
    });
    return { offers: offers, total: total(state.store) };
  }

  /* ───────── Number motion ─────────
     Every count-up also ends on a timer, so the final value lands even when
     animation frames are throttled, and a new call replaces the old one cleanly. */
  var shown = {};
  var COUNT_MS = 560;
  function stopNum(el) {
    window.cancelAnimationFrame(el._raf); window.clearTimeout(el._tm);
    window.cancelAnimationFrame(el._sraf); window.clearTimeout(el._stm);
  }
  function setNum(el, to, o) {
    o = o || {};
    var f = o.fmt || fmt;
    var from = o.from != null ? o.from : (el._v != null ? el._v : to);
    stopNum(el);
    el._v = to;
    var finish = function () { stopNum(el); el.textContent = f(to); };
    if (RM || from === to) { finish(); return; }
    var t0 = performance.now(), dur = o.dur || COUNT_MS, c1 = 1.70158, c3 = c1 + 1;
    el._tm = window.setTimeout(finish, dur + 40);
    var step = function (now) {
      var t = Math.min(1, (now - t0) / dur);
      if (t >= 1) { finish(); return; }
      var e = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); /* overshoot, then settle */
      el.textContent = f(from + (to - from) * e);
      el._raf = window.requestAnimationFrame(step);
    };
    el._raf = window.requestAnimationFrame(step);
  }
  function blank(el) { stopNum(el); el._v = null; el.textContent = '—'; }
  function scramble(el, text, dur) {
    stopNum(el);
    if (RM) { el.textContent = text; return; }
    var pool = '0123456789#%&/', t0 = performance.now(); dur = dur || 800;
    var finish = function () { stopNum(el); el.textContent = text; };
    el._stm = window.setTimeout(finish, dur + 80);
    var step = function (now) {
      var lockedN = Math.floor(Math.min(1, (now - t0) / dur) * text.length), out = '';
      if (lockedN >= text.length) { finish(); return; }
      for (var i = 0; i < text.length; i++) {
        out += (i < lockedN || text[i] === ',' || text[i] === ' ') ? text[i] : pool[Math.floor(Math.random() * pool.length)];
      }
      el.textContent = out;
      el._sraf = window.requestAnimationFrame(step);
    };
    el._sraf = window.requestAnimationFrame(step);
  }

  /* ───────── Painting: every price, bound total and week label on the page ───────── */
  var intFmt = function (n) { return String(Math.round(n)); };
  var NEWS_PAGES = { index: 1, shopping: 1, copilot: 1 };
  function paint() {
    var body = document.body, empty = isNew();
    body.dataset.store = state.store;
    body.dataset.weekStatus = state.weekStatus;
    if (empty) shown = {};
    var next = {};
    $$('[data-price-lidl]').forEach(function (el) {
      var v = parseFloat(el.getAttribute('data-price-' + state.store));
      var key = el.dataset.key;
      if (el._v == null && key && shown[key] != null) el._v = shown[key];
      setNum(el, v);
      if (key) next[key] = v;
    });
    Object.keys(next).forEach(function (k) { shown[k] = next[k]; });
    var texts = {
      store: STORES[state.store].name, 'store-full': STORES[state.store].full,
      week: 'Uge ' + state.week, 'week-lc': 'uge ' + state.week,
      'week-range': WEEKS[state.week].range, 'week-full': WEEKS[state.week].range + ' 2026',
      'week-status': STATUS[state.weekStatus], house: household(),
      'saving-label': savingLabel(), 'saving-note': savingNote()
    };
    var vals = { total: total(state.store), 'total-lidl': total('lidl'), 'total-rema': total('rema'), 'total-kombi': total('kombi'), saving: saving() };
    $$('[data-bind]').forEach(function (el) {
      var k = el.dataset.bind;
      if (texts[k] != null) { el.textContent = texts[k]; return; }
      if (k === 'locked') { if (empty) blank(el); else setNum(el, lockedCount(), { fmt: intFmt }); return; }
      if (vals[k] == null) return;
      if (empty) { blank(el); return; }
      if (el._v == null && shown['b:' + k] != null) el._v = shown['b:' + k];
      setNum(el, vals[k]);
    });
    if (!empty) Object.keys(vals).forEach(function (k) { shown['b:' + k] = vals[k]; });
    $$('[data-set-store]').forEach(function (b) {
      var on = !empty && b.dataset.setStore === state.store;
      if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String(on));
      if (b.hasAttribute('aria-checked')) b.setAttribute('aria-checked', String(on));
      b.disabled = empty;
    });
    var cta = $('#navCta');
    if (cta) cta.textContent = empty ? 'Start ugen' : (state.weekStatus === 'locked' ? 'Uge låst · åbn indkøb' : 'Lås ugens madplan');
    renderSwitch();
    var news = $('#news');
    if (news) {
      var show = !empty && state.news === 'pending' && !!NEWS_PAGES[body.dataset.page];
      news.hidden = !show;
      body.classList.toggle('has-news', show);
    }
  }
  var listeners = [];
  function on(fn) { listeners.push(fn); }
  function notify() { listeners.forEach(function (fn) { fn(state); }); }
  function commit() { save(); notify(); paint(); }

  /* store switch: 260 ms "Genberegner…" + 560 ms count-up keeps every number settled within 900 ms */
  function setStore(s) {
    if (!STORES[s] || s === state.store || isNew()) return;
    state.store = s; save();
    document.body.classList.add('is-recalc');
    window.setTimeout(function () {
      document.body.classList.remove('is-recalc');
      notify(); paint();
      toast('Priser genberegnet for ' + STORES[s].full + ' · ' + fmt(total(s)) + ' kr');
    }, RM ? 0 : 260);
  }
  function lockWeek() {
    if (isNew()) return;
    DISHES.forEach(function (d) { if (!state.lock[d.id]) state.lock[d.id] = 'dig'; });
    state.weekStatus = 'locked'; commit();
    toast('Uge ' + state.week + ' er låst — indkøbslisten er klar');
  }
  function setWeek(n, o) {
    n = Number(n);
    if (!WEEKS[n] || n === state.week) return;
    save();
    state = load(n); shown = {}; save();
    notify(); paint();
    if (!o || !o.silent) toast('Viser uge ' + n + ' · ' + STATUS[state.weekStatus]);
  }
  /* turns a new week into a draft with the four suggestions */
  function startWeek(o) {
    o = o || {};
    if (o.days && o.days.length) state.days = o.days.slice();
    if (o.stores && o.stores.length) state.stores = o.stores.slice();
    if (state.weekStatus === 'new') { state.weekStatus = 'draft'; state.lock = {}; state.kept = {}; }
    if (state.stores.indexOf('lidl') === -1 && state.stores.indexOf('rema') !== -1) state.store = 'rema';
    else if (state.stores.indexOf('rema') === -1) state.store = 'lidl';
    if (o.remember) { setup.weekStores = state.stores.slice(); write(SETUP_KEY, setup); }
    commit();
  }
  function quickStart() {
    if (!isNew()) return;
    var prev = WEEKS[state.week - 1] ? load(state.week - 1).stores : defaultStores();
    if (prev.indexOf('lidl') === -1 && prev.indexOf('rema') === -1) prev = Object.keys(FLYERS);
    startWeek({ stores: prev });
    toast('Uge ' + state.week + ' er startet med ' + prev.map(function (k) { return FLYERS[k].short; }).join(', ') + ' — retterne er forslag');
  }
  function recalcNews(btn) {
    if (state.news !== 'pending') return;
    document.body.classList.add('is-recalc');
    if (btn) { btn.disabled = true; btn.textContent = 'Genberegner…'; }
    window.setTimeout(function () {
      document.body.classList.remove('is-recalc');
      if (btn) { btn.disabled = false; btn.textContent = 'Genberegn ugen'; }
      state.news = 'done'; commit();
      var main = $('#main');
      if (main) { main.setAttribute('tabindex', '-1'); main.focus({ preventScroll: true }); }
      toast('Ugen er genberegnet med REMA 1000\'s nye avis');
    }, RM ? 0 : 600);
  }
  function reset() {
    WEEK_NOS.forEach(function (n) { drop(keyOf(n)); });
    drop(CUR_KEY); drop(SETUP_KEY);
    setup = setup0();
    state = load(WEEK_NOS[0]); shown = {};
    commit(); toast('Demo-data er nulstillet');
  }

  /* ───────── Toast ───────── */
  var toastBox;
  function toast(msg, act) {
    if (!toastBox) {
      toastBox = document.createElement('div');
      toastBox.className = 'toasts'; toastBox.setAttribute('role', 'status'); toastBox.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastBox);
    }
    var t = document.createElement('p');
    t.className = 'toast';
    if (act && act.href) {
      t.appendChild(document.createTextNode(msg + ' '));
      var a = document.createElement('a');
      a.className = 'toast__act'; a.href = act.href; a.textContent = act.label;
      t.appendChild(a);
    } else t.textContent = msg;
    toastBox.appendChild(t);
    window.setTimeout(function () { t.classList.add('is-out'); window.setTimeout(function () { t.remove(); }, 240); }, 3600);
  }

  /* ───────── Icons (one family: 1.8px rounded line) ───────── */
  var ICONS = {
    arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
    chevron: '<path d="M6 9l6 6 6-6"/>',
    prev: '<path d="M15 6l-6 6 6 6"/>',
    next: '<path d="M9 6l6 6-6 6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    sync: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4h-4"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
    dot: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
    missing: '<circle cx="12" cy="12" r="7" stroke-dasharray="3 3"/>',
    play: '<path d="M8.5 6.5l9.5 5.5-9.5 5.5V6.5Z" fill="currentColor"/>',
    pause: '<path d="M9 6.5v11M15 6.5v11"/>',
    more: '<circle cx="6" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.3" fill="currentColor" stroke="none"/>'
  };
  function icon(name) {
    return '<svg class="od-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>';
  }

  /* ───────── Shared dialogs: day picker + "tilføj egen ret" ───────── */
  function dialog(id, cls) {
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('dialog');
      el.id = id; el.className = 'dlg ' + (cls || '');
      document.body.appendChild(el);
    }
    return el;
  }
  /* the picker offers exactly the four cooking evenings that exist in DISHES */
  var NO_COOK_DAYS = ['ons', 'lor', 'son'];
  function cookingDays() {
    return DISHES.map(function (d) { return { key: d.key, label: d.day, id: d.id, who: state.lock[d.id] || '' }; });
  }
  function noCookLine() {
    var names = DAYS.filter(function (d) { return NO_COOK_DAYS.indexOf(d[0]) !== -1; })
      .map(function (d) { return d[1].toLowerCase(); });
    names[0] = names[0].charAt(0).toUpperCase() + names[0].slice(1);
    return names.slice(0, -1).join(', ') + ' og ' + names[names.length - 1] + ' er ikke madlavningsaftener.';
  }
  function askDay(o) {
    o = o || {};
    var dlg = dialog('dayDlg', 'dlg--day');
    var opener = document.activeElement;
    var days = cookingDays();
    dlg.innerHTML = '<form method="dialog" class="dlg__inner">' +
      '<p class="label" id="dayDlgTitle">' + esc(o.title || 'Vælg en dag') + '</p>' +
      '<div class="daychips dlg__days" role="group" aria-labelledby="dayDlgTitle">' + days.map(function (d) {
        var locked = d.who ? ' daychip--locked' : '';
        return '<button type="button" class="daychip' + locked + '" data-day="' + d.key + '"' +
          (d.who ? ' aria-disabled="true" aria-label="' + esc(d.label + ' — låst af ' + d.who) + '" title="' + esc('Låst af ' + d.who) + '"' : '') + '>' +
          '<span>' + d.label + '</span>' + (d.who ? '<span class="daychip__lock">' + icon('lock') + '</span>' : '') + '</button>';
      }).join('') + '</div>' +
      '<p class="mononote" id="dayDlgNote">' + esc(noCookLine()) + '</p>' +
      '<div class="dlg__nav"><button type="button" class="btn btn--line btn--small" data-close>Annuller</button></div>' +
      '</form>';
    var picked = false;
    dlg.onclick = function (e) {
      var b = e.target.closest('[data-day]');
      if (b) { picked = true; dlg.close(); if (o.onPick) o.onPick(b.dataset.day); return; }
      if (e.target.closest('[data-close]')) dlg.close();
    };
    dlg.onclose = function () {
      if (!picked && o.onCancel) o.onCancel();
      if (opener && opener !== document.body && document.contains(opener) && typeof opener.focus === 'function') opener.focus();
    };
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    var f = dlg.querySelector('[data-day]:not([aria-disabled])'); if (f) f.focus();
  }

  function seasonBoxes(sel) {
    return Object.keys(SEASONS).map(function (k) {
      return '<label class="opt opt--tight"><input type="checkbox" name="season" value="' + k + '"' + (sel.indexOf(k) !== -1 ? ' checked' : '') + '><span class="opt__mark">' +
        svgCheck() + '</span><span class="opt__text"><span>' + SEASONS[k] + '</span></span></label>';
    }).join('');
  }
  function svgCheck() { return '<svg class="od-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'; }
  function options(obj, val) {
    return Object.keys(obj).map(function (k) {
      return '<option value="' + esc(k) + '"' + (k === val ? ' selected' : '') + '>' + esc(obj[k]) + '</option>';
    }).join('');
  }
  function ingRow(v) {
    v = v || {};
    return '<div class="ingrow">' +
      '<input type="text" data-f="name" placeholder="Vare" value="' + esc(v.name || '') + '" aria-label="Vare">' +
      '<input type="text" data-f="qty" placeholder="Mængde" value="' + esc(v.qty || '') + '" aria-label="Mængde">' +
      '<input type="number" data-f="lidl" placeholder="Lidl" step="0.01" min="0" value="' + (v.lidl != null ? v.lidl : '') + '" aria-label="Pris Lidl">' +
      '<input type="number" data-f="rema" placeholder="REMA" step="0.01" min="0" value="' + (v.rema != null ? v.rema : '') + '" aria-label="Pris REMA 1000">' +
      '<button type="button" class="ingrow__del" data-del aria-label="Fjern vare">×</button></div>';
  }
  function openRecipeForm(o) {
    o = o || {};
    var edit = o.recipe || null;
    var dlg = dialog('recipeDlg', 'dlg--recipe');
    dlg.innerHTML = '<form method="dialog" class="dlg__inner">' +
      '<header class="dlg__head"><p class="label">' + (edit ? 'Rediger egen ret' : 'Tilføj egen ret') + '</p>' +
        '<button type="button" class="dlg__x" data-close aria-label="Luk">×</button></header>' +
      (o.day ? '<p class="mononote">Gemmes på ' + esc((DAYS.filter(function (d) { return d[0] === o.day; })[0] || ['', o.day])[1]) + '.</p>' : '') +
      '<div class="dlg__grid">' +
        '<div class="tfield dlg__wide"><label class="label" for="rfName">Retnavn (påkrævet)</label>' +
          '<input id="rfName" type="text" value="' + esc(edit ? edit.name : '') + '" aria-describedby="rfErr"><p class="err" id="rfErr" hidden>Skriv et navn på retten.</p></div>' +
        '<div class="tfield"><label class="label" for="rfCat">Kategori</label><select id="rfCat">' + options(CATS, edit ? edit.cat : 'suppe') + '</select></div>' +
        '<div class="tfield"><label class="label" for="rfProtein">Protein</label><select id="rfProtein">' + options(PROTEINS, edit ? edit.protein : 'ingen') + '</select></div>' +
        '<div class="tfield"><label class="label" for="rfCuisine">Cuisine</label><select id="rfCuisine">' + options(CUISINES, edit ? edit.cuisine : 'dansk') + '</select></div>' +
        '<div class="tfield"><label class="label" for="rfMin">Minutter</label><input id="rfMin" type="number" min="5" max="240" step="5" value="' + (edit ? edit.minutes : 30) + '"></div>' +
        '<div class="tfield"><label class="label" for="rfDiff">Sværhedsgrad</label><select id="rfDiff">' + options(DIFFS, edit ? edit.difficulty : 'let') + '</select></div>' +
        '<div class="tfield dlg__wide"><span class="label">Årstid</span><div class="dlg__seasons">' + seasonBoxes(edit ? edit.season : []) + '</div></div>' +
        '<div class="tfield dlg__wide"><label class="label" for="rfKid">Til Sommer</label><textarea id="rfKid" rows="2">' + esc(edit ? edit.kid : '') + '</textarea></div>' +
        '<div class="dlg__wide"><div class="dlg__inghead"><span class="label">Ingredienser</span><button type="button" class="link" data-adding>+ Tilføj vare</button></div>' +
          '<div id="rfIng">' + ((edit && edit.ing && edit.ing.length ? edit.ing : [{}]).map(ingRow).join('')) + '</div></div>' +
      '</div>' +
      '<div class="dlg__nav"><button type="button" class="btn btn--line btn--small" data-close>Annuller</button>' +
        '<button type="button" class="btn btn--ink btn--small" data-save>Gem ret</button></div>' +
      '</form>';
    dlg.onclick = function (e) {
      if (e.target.closest('[data-del]')) { var row = e.target.closest('.ingrow'); if (row) row.remove(); return; }
      if (e.target.closest('[data-adding]')) {
        var box = dlg.querySelector('#rfIng');
        var div = document.createElement('div'); div.innerHTML = ingRow({});
        box.appendChild(div.firstChild); var i = box.querySelector('.ingrow:last-child input'); if (i) i.focus();
        return;
      }
      if (!e.target.closest('[data-save]')) return;
      var name = dlg.querySelector('#rfName').value.trim();
      var err = dlg.querySelector('#rfErr');
      if (!name) { err.hidden = false; dlg.querySelector('#rfName').focus(); return; }
      err.hidden = true;
      var ing = Array.prototype.slice.call(dlg.querySelectorAll('.ingrow')).map(function (r) {
        var g = function (f) { return r.querySelector('[data-f="' + f + '"]').value.trim(); };
        return { name: g('name'), qty: g('qty'), lidl: Number(g('lidl')) || 0, rema: Number(g('rema')) || 0 };
      }).filter(function (x) { return x.name; });
      var lidl = round2(ing.reduce(function (s, x) { return s + x.lidl; }, 0));
      var rema = round2(ing.reduce(function (s, x) { return s + x.rema; }, 0));
      var combo = round2(ing.reduce(function (s, x) { return s + Math.min(x.lidl || x.rema, x.rema || x.lidl); }, 0));
      var season = Array.prototype.slice.call(dlg.querySelectorAll('input[name="season"]:checked')).map(function (i) { return i.value; });
      var rec = {
        id: edit ? edit.id : 'e-' + Date.now(),
        name: name,
        cat: dlg.querySelector('#rfCat').value,
        protein: dlg.querySelector('#rfProtein').value,
        cuisine: dlg.querySelector('#rfCuisine').value,
        minutes: Number(dlg.querySelector('#rfMin').value) || 30,
        difficulty: dlg.querySelector('#rfDiff').value,
        season: season.length ? season : SEASON_ALL.slice(),
        servings: edit && edit.servings ? edit.servings : 4,
        kid: dlg.querySelector('#rfKid').value.trim() || 'Laves mild og skæres i børnevenlige stykker.',
        offers: [],
        ing: ing,
        base: { lidl: lidl || 0, rema: rema || 0, kombi: combo || 0 },
        custom: true
      };
      var list = ownRecipes();
      if (edit) {
        list = list.map(function (r) { return r.id === edit.id ? rec : r; });
      } else list.push(rec);
      saveOwn(list);
      dlg.close();
      if (o.onSave) o.onSave(rec);
    };
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    var n = dlg.querySelector('#rfName'); if (n) n.focus();
  }

  /* ───────── Chrome: nav (with week switcher), news banner, footer ───────── */
  var switchHtml = '';
  function renderSwitch() {
    var box = $('#wk'); if (!box) return;
    var i = WEEK_NOS.indexOf(state.week);
    var start = Math.max(0, Math.min(i - 1, WEEK_NOS.length - 2));
    var html = '<button type="button" class="wk__nav" data-week-step="-1" aria-label="Forrige uge"' + (i === 0 ? ' disabled' : '') + '>' + icon('prev') + '</button>' +
      WEEK_NOS.slice(start, start + 2).map(function (n) {
        var st = weekStatusOf(n), text = 'Uge ' + n + ', ' + WEEKS[n].range + ', ' + STATUS[st];
        return '<button type="button" class="wk__week" data-week="' + n + '" data-status="' + st + '"' + (n === state.week ? ' aria-current="true"' : '') +
          ' aria-label="' + text + '" title="' + text + '"><span class="wk__dot" aria-hidden="true"></span><span>Uge ' + n + '</span></button>';
      }).join('') +
      '<button type="button" class="wk__nav" data-week-step="1" aria-label="Næste uge"' + (i === WEEK_NOS.length - 1 ? ' disabled' : '') + '>' + icon('next') + '</button>';
    if (html === switchHtml) return;
    var hadFocus = box.contains(document.activeElement);
    switchHtml = html; box.innerHTML = html;
    if (hadFocus) { var f = $('[aria-current="true"]', box); if (f) f.focus(); }
  }
  function buildChrome() {
    var page = document.body.dataset.page || '';
    document.body.dataset.weekStatus = state.weekStatus;
    var links = [['index', 'index.html', 'Overblik'], ['ugestart', 'ugestart.html', 'Ugestart'], ['inspiration', 'inspiration.html', 'Inspiration'], ['shopping', 'shopping.html', 'Indkøb & bon'], ['copilot', 'copilot.html', 'Copilot'], ['setup', 'setup.html', 'Setup']];
    var nav = $('#nav');
    if (nav) {
      nav.className = 'nav';
      nav.innerHTML =
        '<div class="nav__pill">' +
          '<a class="nav__brand" href="index.html" aria-label="gaffel. — ugeoverblik">gaffel.</a>' +
          '<div class="nav__store">' +
            '<button type="button" class="store-btn" id="storeBtn" aria-haspopup="true" aria-expanded="false" aria-controls="storeMenu">' +
              '<span class="store__val"><span data-bind="store"></span><span class="store__sum"> · <span data-bind="total"></span> kr</span></span>' +
              '<span class="store__busy">Genberegner…</span>' + icon('chevron') +
            '</button>' +
            '<div class="menu" id="storeMenu" role="menu" aria-label="Vælg butik" hidden>' +
              ['lidl', 'rema', 'kombi'].map(function (s) {
                return '<button type="button" role="menuitemradio" aria-checked="false" data-set-store="' + s + '"><span>' + STORES[s].full + '</span><span class="num"><span data-bind="total-' + s + '"></span> kr</span></button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<button type="button" class="nav__toggle" id="navToggle" aria-expanded="false" aria-controls="navPanel">Menu</button>' +
          '<div class="nav__panel" id="navPanel">' +
            '<div class="wk" id="wk" role="group" aria-label="Skift uge"></div>' +
            '<nav class="nav__links" aria-label="Primær">' +
              links.map(function (l) { return '<a href="' + l[1] + '"' + (l[0] === page ? ' aria-current="page"' : '') + '>' + l[2] + '</a>'; }).join('') +
            '</nav>' +
            '<button type="button" class="btn btn--terra" id="navCta">Lås ugens madplan</button>' +
          '</div>' +
        '</div>';
      var storeBtn = $('#storeBtn'), menu = $('#storeMenu'), toggle = $('#navToggle');
      var closeMenu = function (refocus) { if (menu.hidden) return; menu.hidden = true; storeBtn.setAttribute('aria-expanded', 'false'); if (refocus) storeBtn.focus(); };
      storeBtn.addEventListener('click', function () {
        var open = menu.hidden; menu.hidden = !open; storeBtn.setAttribute('aria-expanded', String(open));
        if (open) { var cur = $('[aria-checked="true"]', menu) || $('button:not([disabled])', menu); if (cur) cur.focus(); }
      });
      menu.addEventListener('click', function (e) { if (e.target.closest('button')) closeMenu(true); });
      document.addEventListener('click', function (e) {
        if (!e.target.closest('.nav__store')) closeMenu(false);
        if (!e.target.closest('.nav__pill')) { nav.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        closeMenu(true);
        if (nav.classList.contains('is-open')) { nav.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
      });
      toggle.addEventListener('click', function () { var o = nav.classList.toggle('is-open'); toggle.setAttribute('aria-expanded', String(o)); });
      $('#wk').addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b || b.disabled) return;
        if (b.dataset.week) setWeek(b.dataset.week);
        else if (b.dataset.weekStep) setWeek(WEEK_NOS[WEEK_NOS.indexOf(state.week) + Number(b.dataset.weekStep)]);
        var f = $('[aria-current="true"]', $('#wk')); if (f) f.focus();
      });
      $('#navCta').addEventListener('click', function () {
        if (isNew()) { window.location.href = 'ugestart.html'; }
        else if (state.weekStatus === 'locked') { window.location.href = 'shopping.html'; }
        else { lockWeek(); }
      });
    }
    var main = $('#main');
    if (main && NEWS_PAGES[page]) {
      var news = document.createElement('aside');
      news.className = 'news on-dark'; news.id = 'news'; news.hidden = true;
      news.setAttribute('aria-label', 'Ny tilbudsavis');
      news.innerHTML = '<p><strong>REMA 1000 har ny avis fra i dag.</strong> 3 af dine retter er blevet billigere — samlet <span class="num">' + fmt(NEWS.sum) + ' kr</span>.</p>' +
        '<button type="button" class="btn btn--chalk btn--small" id="newsBtn">Genberegn ugen</button>';
      main.insertBefore(news, main.firstChild);
      $('#newsBtn').addEventListener('click', function () { recalcNews(this); });
    }
    var foot = $('#footer');
    if (foot) {
      foot.className = 'footer on-dark';
      foot.innerHTML =
        '<div class="footer__cols">' +
          '<div><p class="label">Husstand</p><ul><li data-bind="house"></li><li>8600 Silkeborg</li><li>Lidl Silkeborg · REMA 1000 · Netto Borgergade</li></ul></div>' +
          '<div><p class="label">Skærme</p><ul>' + links.map(function (l) { return '<li><a href="' + l[1] + '">' + l[2] + '</a></li>'; }).join('') + '</ul></div>' +
          '<div><p class="label">Prototype</p><ul><li><span data-bind="week"></span> · <span data-bind="week-full"></span> · <span data-bind="week-status"></span></li><li><button type="button" id="resetDemo" style="text-decoration:underline">Nulstil demo-data</button></li></ul></div>' +
        '</div>' +
        '<p class="footer__mark" aria-hidden="true">gaffel.</p>';
      $('#resetDemo').addEventListener('click', reset);
    }
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-set-store]');
      if (b && !b.disabled) setStore(b.dataset.setStore);
    });
  }

  /* ───────── Kinetic type + scroll motion ───────── */
  function splitWave() {
    $$('[data-wave]').forEach(function (el) {
      var text = el.textContent; el.setAttribute('aria-label', text); el.classList.add('wave');
      el.innerHTML = text.split('').map(function (ch, i) { return '<span aria-hidden="true" style="--i:' + i + '">' + esc(ch) + '</span>'; }).join('');
    });
  }
  var fills = [], parallax = [];
  function splitFill() {
    $$('[data-fill]').forEach(function (el) {
      var words = el.textContent.trim().split(/\s+/);
      el.setAttribute('aria-label', words.join(' ')); el.classList.add('fill-text');
      el.innerHTML = words.map(function (w) { return '<span class="w" aria-hidden="true">' + esc(w) + '</span>'; }).join(' ');
      var spans = $$('.w', el);
      if (RM) spans.forEach(function (s) { s.classList.add('on'); });
      fills.push({ el: el, words: spans });
    });
  }
  var ticking = false;
  function onScroll() {
    if (ticking) return; ticking = true;
    window.requestAnimationFrame(function () {
      ticking = false;
      var vh = window.innerHeight;
      fills.forEach(function (f) {
        var r = f.el.getBoundingClientRect();
        var p = Math.max(0, Math.min(1, (vh * 0.92 - r.top) / (vh * 0.5)));
        var n = Math.round(p * f.words.length);
        f.words.forEach(function (w, i) { w.classList.toggle('on', i < n); });
      });
      var y = Math.min(window.scrollY, 800);
      parallax.forEach(function (el) { el.style.setProperty('--py', (-y * 0.05).toFixed(1) + 'px'); });
    });
  }
  var io = null;
  function observe(scope) {
    var els = $$('.reveal, .mask-io, .donut', scope || document);
    if (!io) { els.forEach(function (el) { el.classList.add('is-in'); }); return; }
    els.forEach(function (el) { if (!el.classList.contains('is-in')) io.observe(el); });
  }

  /* the intro must never depend on animation frames alone: frame, timer and load all make the page ready */
  var isReady = false;
  function ready() {
    if (isReady) return; isReady = true;
    root.classList.add('is-ready');
    $$('[data-scramble]').forEach(function (el) {
      window.setTimeout(function () {
        if (isNew() || el._v == null) return;
        scramble(el, fmt(el._v), 800);
      }, RM ? 0 : 520);
    });
    /* same safety net for scroll reveals when the observer never reports */
    window.setTimeout(function () {
      var vh = window.innerHeight;
      $$('.reveal:not(.is-in), .mask-io:not(.is-in), .donut:not(.is-in)').forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < vh && r.bottom > 0) el.classList.add('is-in');
      });
    }, 1200);
  }

  function init() {
    if ('IntersectionObserver' in window && !RM) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    }
    splitWave(); splitFill(); observe();
    paint();
    if (!RM) {
      parallax = $$('[data-parallax]');
      if (fills.length || parallax.length) { window.addEventListener('scroll', onScroll, { passive: true }); onScroll(); }
      if (typeof window.Lenis === 'function') {
        try {
          var lenis = new window.Lenis({ lerp: 0.08, wheelMultiplier: 1.1 });
          var raf = function (t) { lenis.raf(t); window.requestAnimationFrame(raf); };
          window.requestAnimationFrame(raf);
          G.lenis = lenis;
        } catch (e) { /* native scroll */ }
      }
    }
    window.requestAnimationFrame(function () { window.requestAnimationFrame(ready); });
    window.setTimeout(ready, 120);
    window.addEventListener('load', ready);
  }

  /* ───────── Ventetilstand: G.loader ─────────
     Loaderen er mærket, der arbejder: gaffel. i serif med en bølge over bogstaverne,
     ét trin skrevet under og én 1 px linje, der fyldes over den samlede tid. */
  var LOAD_LINES = ['Læser aviser', 'Finder tilbud', 'Sætter retter', 'Regner kurven'];
  var MARK = ['g', 'a', 'f', 'f', 'e', 'l'];
  function markHtml() {
    return MARK.map(function (ch, i) {
      return '<span class="od-load__ch" style="--i:' + i + '">' + ch + '</span>';
    }).join('') + '<span class="od-load__ch od-load__ch--dot" style="--i:' + MARK.length + '">.</span>';
  }

  function loader(opts) {
    opts = opts || {};
    var steps = (opts.steps || []).slice(0, 4);
    if (!steps.length) steps = ['Et øjeblik'];
    var lines = (opts.lines && opts.lines.length ? opts.lines : LOAD_LINES).slice();
    var ms = Math.max(80, Number(opts.ms) || 700);
    var total = steps.length * ms;
    var timers = [], finished = false, stepsDone = false, workDone = false, callback = null, removed = false;

    var el = document.createElement('div');
    el.className = 'od-load';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-busy', 'true');
    el.style.setProperty('--od-total', total + 'ms');

    el.innerHTML =
      (opts.label ? '<p class="od-load__label label">' + esc(opts.label) + '</p>' : '') +
      '<div class="od-load__inner">' +
      '<div class="od-load__mark" aria-hidden="true">' + markHtml() + '</div>' +
      '<h2 class="od-load__line serif" id="odLoadLine" tabindex="-1" aria-live="polite"><span></span></h2>' +
      '<div class="od-load__bar"><span></span></div>' +
      '<div class="od-load__slow" hidden><p>Det tager lidt længere tid end normalt.</p>' +
        '<button type="button" class="od-load__btn">Fortsæt alligevel</button></div>' +
      '</div>';

    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.appendChild(el);

    var lineWrap = $('.od-load__line span', el);
    var lineText = $('.od-load__line', el);
    var bar = $('.od-load__bar > span', el);
    var slow = $('.od-load__slow', el);
    var btn = $('.od-load__btn', el);

    function setLine(txt, instant) {
      if (instant || RM) { lineWrap.textContent = txt; lineWrap.classList.remove('is-out'); return; }
      lineWrap.classList.add('is-out');
      timers.push(window.setTimeout(function () {
        lineWrap.textContent = txt;
        lineWrap.classList.remove('is-out');
      }, 90));
    }
    setLine(lines[0] || steps[0], true);

    steps.forEach(function (label, i) {
      if (i > 0) {
        timers.push(window.setTimeout(function () {
          setLine(lines[i] || steps[i]);
        }, i * ms));
      }
      timers.push(window.setTimeout(function () {
        if (i === steps.length - 1) { stepsDone = true; tryFinish(); }
      }, (i + 1) * ms));
    });

    /* linjen skal også fyldes, hvis animation frames er spærret (baggrundsfane, reduced motion) */
    function startBar() { bar.style.transform = 'scaleX(1)'; }
    if (RM) startBar();
    else {
      window.requestAnimationFrame(function () { window.requestAnimationFrame(startBar); });
      timers.push(window.setTimeout(startBar, 80));
    }

    timers.push(window.setTimeout(function () { slow.hidden = false; }, 6000));
    /* fejl-værn: en loader må aldrig efterlade en tom side */
    var failsafe = window.setTimeout(function () { finishNow(); }, 10000);
    timers.push(failsafe);

    function finishNow() {
      if (finished) return; finished = true;
      timers.forEach(function (t) { window.clearTimeout(t); });
      var cb = callback; callback = null;
      if (cb) { try { cb(); } catch (err) { window.setTimeout(function () { throw err; }, 0); } }
      remove();
    }
    function remove() {
      if (removed) return; removed = true;
      document.body.style.overflow = prevOverflow;
      el.classList.add('is-out');
      window.setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, RM ? 0 : 240);
    }
    function tryFinish() {
      if (finished || !stepsDone || !workDone) return;
      finishNow();
    }
    function hurry() { stepsDone = true; finishNow(); }

    btn.addEventListener('click', hurry);
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
    });
    document.addEventListener('keydown', function guardEscape(e) {
      if (removed) { document.removeEventListener('keydown', guardEscape); return; }
      if (e.key !== 'Escape') return;
      e.stopPropagation();
    });

    try { lineText.focus({ preventScroll: true }); } catch (e) { lineText.focus(); }

    return {
      el: el,
      done: function (cb) { callback = cb; workDone = true; tryFinish(); return this; },
      hurry: hurry
    };
  }

  /* ───────── Recipe drafts, scaling, swaps and deterministic allergen filter ───────── */
  var EXAMPLE_DRAFTS = {
    /* prototype only: example model output, not shipped content */
    'r-kartoffelsuppe': {
      servings: 4,
      ingredients: [
        { n: 'Kartofler', q: 900, u: 'g', key: 'kartofler' },
        { n: 'Porrer', q: 3, u: 'stk', key: 'porrer' },
        { n: 'Bacon i tern', q: 200, u: 'g', key: 'bacon' },
        { n: 'Fløde', q: 250, u: 'ml', key: 'floede' },
        { n: 'Purløg', q: 1, u: 'bundt', key: 'purloeg' },
        { n: 'Grøntsagsbouillon', q: 750, u: 'ml', key: null },
        { n: 'Hvidløg', q: 2, u: 'fed', key: null },
        { n: 'Olivenolie', q: 2, u: 'spsk', key: null }
      ],
      steps: [
        { t: 'Gør grøntsagerne klar', d: 'Skræl kartoflerne og skær dem i grove tern. Flæk porrerne på langs, skyl sandet grundigt ud og snit dem i skiver sammen med hvidløget.', timerSec: 0 },
        { t: 'Sautér og kog mørt', d: 'Varm olivenolie i en rummelig gryde, vend porrer og hvidløg i 3 minutter uden at de tager farve, og hæld kartofler samt bouillon ved. Lad det simre under låg.', timerSec: 900 },
        { t: 'Rist bacontern sprøde', d: 'Steg baconternene på en tør pande ved middel varme, til fedtet er smeltet fra og ternene er gyldne. Læg dem på køkkenrulle og klip purløget fint.', timerSec: 360 },
        { t: 'Blend og rund af', d: 'Blend suppen helt glat med stavblender, rør fløden i ved lav varme og smag til med salt og friskkværnet peber. Top med bacon og purløg i skåle ved bordet.', dNoDairy: 'Blend suppen helt glat med stavblender, justér konsistensen med lidt ekstra varm bouillon og et skvæt olivenolie, og smag til med salt og peber.', timerSec: 0 }
      ],
      tips: ['Gem lidt af kogevandet før du blender, så du selv kan styre hvor tyk suppen bliver.', 'Bacon og purløg i skåle ved bordet gør det let for barnet selv at vælge topping.']
    },
    /* prototype only: example model output, not shipped content */
    'r-kyllingesalat': {
      servings: 4,
      ingredients: [
        { n: 'Kyllingebryst', q: 450, u: 'g', key: 'bryst' },
        { n: 'Mango', q: 1, u: 'stk', key: 'mango' },
        { n: 'Gulerødder', q: 350, u: 'g', key: 'gulerod' },
        { n: 'Hvidkål, fintsnittet', q: 250, u: 'g', key: 'hvidkaal' },
        { n: 'Jordnødder, usaltede', q: 70, u: 'g', key: null },
        { n: 'Frisk koriander', q: 1, u: 'bundt', key: null },
        { n: 'Limesaft', q: 3, u: 'spsk', key: null },
        { n: 'Sojasauce', q: 2, u: 'spsk', key: null },
        { n: 'Olivenolie', q: 1.5, u: 'spsk', key: null }
      ],
      steps: [
        { t: 'Steg kyllingebrystet saftigt', d: 'Dup kyllingebrystet tørt, krydr med lidt salt og steg det i olivenolie ved jævn varme på begge sider, til det er gennemstegt. Lad kødet hvile på brættet.', timerSec: 720 },
        { t: 'Snit sprødt grønt og mango', d: 'Snit hvidkålen helt fint, skræl gulerødderne i lange bånd eller tændstikker, og skær mangoen i mundrette tern. Pluk korianderbladene groft.', timerSec: 0 },
        { t: 'Rist peanuts og rør dressing', d: 'Rist jordnødderne let på en tør pande, til de dufter, og hak dem groft. Pisk limesaft, sojasauce og lidt olivenolie sammen i en lille skål.', dNoPeanuts: 'Varm panden kort af og pisk en hurtig dressing af limesaft og olivenolie i en lille skål, smagt til med salt.', timerSec: 180 },
        { t: 'Skær ud og vend ved bordet', d: 'Skær kyllingen i skrå skiver, vend kål, gulerod og mango let med dressingen, og sæt koriander samt peanuts i skåle ved siden af.', timerSec: 0 }
      ],
      tips: ['Tag en håndfuld kylling, mango og gulerod fra før dressingen vendes i, så børneportionen holdes helt mild.']
    },
    /* prototype only: example model output, not shipped content */
    'r-biksemad': {
      servings: 4,
      ingredients: [
        { n: 'Kartofler', q: 1000, u: 'g', key: 'kartofler' },
        { n: 'Bacon i tern', q: 200, u: 'g', key: 'bacon' },
        { n: 'Zittauerløg', q: 2, u: 'stk', key: null },
        { n: 'Spejlæg', q: 4, u: 'stk', key: null },
        { n: 'Syltede rødbeder', q: 150, u: 'g', key: null },
        { n: 'Purløg', q: 0.5, u: 'bundt', key: 'purloeg' },
        { n: 'Olivenolie', q: 2, u: 'spsk', key: null }
      ],
      steps: [
        { t: 'Forbered kartofler og løg', d: 'Skær kartoflerne i ensartede tern på cirka 1,5 cm og dup dem helt tørre i et rent viskestykke. Hak løgene groft.', timerSec: 0 },
        { t: 'Rist kartoflerne gyldne', d: 'Varm olivenolie på en bred pande og steg kartoffelternene ved god varme uden at vende for tit, så de får sprød skorpe på fladerne.', timerSec: 600 },
        { t: 'Vend bacon og løg med', d: 'Skru lidt ned, tilsæt bacontern og løg på panden og lad dem stege med, til løgene er bløde og søde og baconen er sprød.', timerSec: 240 },
        { t: 'Steg spejlæg og anret', d: 'Steg æggene på en separat pande, til hviderne har sat sig fast. Drys biksemaden med klippet purløg og servér med rødbeder ved siden af.', dNoEgg: 'Smag biksemaden til med salt og friskkværnet peber, drys med klippet purløg og servér rygende varm med syltede rødbeder ved siden af.', timerSec: 0 }
      ],
      tips: ['Tørre kartoffeltern bruner langt bedre end våde — brug gerne restekartofler fra dagen før hvis du har dem.']
    },
    /* prototype only: example model output, not shipped content */
    'r-salsicciapasta': {
      servings: 4,
      ingredients: [
        { n: 'Pasta', q: 400, u: 'g', key: null },
        { n: 'Salsiccia', q: 300, u: 'g', key: 'salsiccia' },
        { n: 'Rød peberfrugt', q: 2, u: 'stk', key: 'peber' },
        { n: 'Fløde', q: 250, u: 'ml', key: 'floede' },
        { n: 'Grana Padano', q: 80, u: 'g', key: 'grana' },
        { n: 'Hvidløg', q: 2, u: 'fed', key: null },
        { n: 'Olivenolie', q: 1.5, u: 'spsk', key: null }
      ],
      steps: [
        { t: 'Tril små kødboller', d: 'Klem farsen ud af salsicciapølserne og form den til små mundrette kødboller. Skær peberfrugten i strimler og hak hvidløget fint.', timerSec: 0 },
        { t: 'Brun kødboller og peberfrugt', d: 'Steg kødbollerne gyldne hele vejen rundt i olivenolie på en dyb pande. Tilsæt peberfrugt og hvidløg de sidste par minutter.', timerSec: 360 },
        { t: 'Kog pastaen al dente', d: 'Kog pastaen i rigeligt letsaltet vand og gem en kop af det stivelsesholdige pastavand, før du hælder resten fra.', dNoGluten: 'Varm panden videre ved lavt blus med lidt vand, så peberfrugt og kødboller bliver helt møre til servering.', timerSec: 600 },
        { t: 'Saml den cremede pande', d: 'Hæld fløde og lidt pastavand ved kødbollerne og lad sovsen simre let ind, til den hænger ved pastaen.', dNoDairy: 'Vend peberfrugt og kødboller med en øse kogevand og god olivenolie, så saften fra panden danner en let, blank sky.', timerSec: 420 },
        { t: 'Vend og servér', d: 'Vend pastaen i panden, tag børneportionen fra før ekstra peber, og riv Grana Padano over ved bordet.', dNoDairy: 'Vend det hele sammen i panden, tag børneportionen fra før ekstra sort peber, og servér straks.', timerSec: 0 }
      ],
      tips: ['Pastavandet binder sovsen sammen, så du behøver mindre fløde for at få en blank overflade.']
    },
    /* prototype only: example model output, not shipped content */
    'r-fiskefrikadeller': {
      servings: 4,
      ingredients: [
        { n: 'Groft rørt torskefars', q: 600, u: 'g', key: null },
        { n: 'Kartofler', q: 800, u: 'g', key: 'kartofler' },
        { n: 'Gulerødder', q: 300, u: 'g', key: 'gulerod' },
        { n: 'Rugbrød i skiver', q: 4, u: 'stk', key: null },
        { n: 'Remoulade', q: 120, u: 'g', key: null },
        { n: 'Citronsaft', q: 1.5, u: 'spsk', key: null },
        { n: 'Purløg', q: 0.5, u: 'bundt', key: 'purloeg' },
        { n: 'Olivenolie', q: 2, u: 'spsk', key: null }
      ],
      steps: [
        { t: 'Sæt kartoflerne over', d: 'Skrub kartoflerne rene, dæk dem med vand og lidt salt i en gryde, og kog dem netop møre under låg.', timerSec: 1080 },
        { t: 'Gør gulerodsstave og bord klar', d: 'Skræl gulerødderne og skær dem i stave til gnavegrønt. Klip purløget og sæt remoulade samt rugbrød frem i små fade.', timerSec: 0 },
        { t: 'Steg små gyldne frikadeller', d: 'Form fiskefarsen med en våd spiseske til små frikadeller og steg dem i olivenolie ved middel varme i 4 minutter på hver side.', timerSec: 480 },
        { t: 'Dryp med citron og servér', d: 'Dryp de lune kartofler med lidt olivenolie og purløg, og servér frikadellerne med aftensmænd og gulerodsstave.', timerSec: 0 }
      ],
      tips: ['Hold en kop koldt vand ved komfuret til skeen — så slipper farsen hver gang uden at klistre.']
    },
    /* prototype only: example model output, not shipped content */
    'r-linsecurry': {
      servings: 4,
      ingredients: [
        { n: 'Røde linser', q: 300, u: 'g', key: null },
        { n: 'Kokosmælk', q: 400, u: 'ml', key: null },
        { n: 'Jasminris', q: 320, u: 'g', key: null },
        { n: 'Gulerødder', q: 350, u: 'g', key: 'gulerod' },
        { n: 'Hakkede tomater', q: 400, u: 'g', key: null },
        { n: 'Mild karry', q: 2, u: 'tsk', key: null },
        { n: 'Hvidløg', q: 2, u: 'fed', key: null },
        { n: 'Olivenolie', q: 1.5, u: 'spsk', key: null }
      ],
      steps: [
        { t: 'Skyl linser og svits krydderier', d: 'Skyl de røde linser i koldt vand. Riv gulerødderne groft, hak hvidløget, og varm dem i olivenolie med mild karry i et minut.', timerSec: 0 },
        { t: 'Simr linsecurryen cremet', d: 'Vend linser, hakkede tomater, kokosmælk og 2 dl vand i gryden. Lad curryen simre stille uden låg og rør undervejs, til linserne er helt bløde.', timerSec: 1080 },
        { t: 'Kog risene sideløbende', d: 'Skyl jasminrisene og kog dem under tætsluttende låg ved lav varme, så de er luftige samtidig med curryen.', timerSec: 720 },
        { t: 'Tag børneportionen fra og smag til', d: 'Smag curryen til med salt, øs en mild portion op til barnet, og giv de voksnes skåle ekstra peber ved bordet.', timerSec: 0 }
      ],
      tips: ['Curryen tykner hurtigt når den hviler — rør et skvæt varmt vand i ved genopvarmning dagen efter.']
    }
  };

  var ITEM_SWAPS = {
    kartofler: [
      { n: 'Søde kartofler', delta: { lidl: 4.00, rema: 3.50, kombi: 3.50 } },
      { n: 'Knoldselleri i tern', delta: { lidl: -1.00, rema: -2.00, kombi: -1.00 } },
      { n: 'Pastinakker', delta: { lidl: 2.00, rema: 1.50, kombi: 1.50 } }
    ],
    porrer: [
      { n: 'Forårsløg', delta: { lidl: -2.00, rema: -1.00, kombi: -1.00 } },
      { n: 'Zittauerløg', delta: { lidl: -4.00, rema: -3.50, kombi: -3.50 } },
      { n: 'Fennikel', delta: { lidl: 3.00, rema: 4.00, kombi: 3.00 } }
    ],
    mango: [
      { n: 'Frisk ananas', delta: { lidl: 4.00, rema: 6.65, kombi: 4.00 } },
      { n: 'Modne pærer i tern', delta: { lidl: -2.00, rema: -1.50, kombi: -1.50 } },
      { n: 'Danske æbler i både', delta: { lidl: -3.00, rema: -1.35, kombi: -1.35 } }
    ],
    purloeg: [
      { n: 'Bredbladet persille', delta: { lidl: 1.00, rema: -2.00, kombi: 1.00 } },
      { n: 'Forårsløg i tynde ringe', delta: { lidl: 2.00, rema: -1.00, kombi: 2.00 } },
      { n: 'Frisk dild', delta: { lidl: 1.50, rema: -1.50, kombi: 1.50 } }
    ],
    hvidkaal: [
      { n: 'Spidskål, fintsnittet', delta: { lidl: 3.00, rema: 2.00, kombi: 3.00 } },
      { n: 'Rødkål, fintsnittet', delta: { lidl: 1.00, rema: 0.50, kombi: 1.00 } },
      { n: 'Hjertesalat', delta: { lidl: 4.00, rema: 3.00, kombi: 4.00 } }
    ],
    peber: [
      { n: 'Gul peberfrugt', delta: { lidl: 1.00, rema: 0.50, kombi: 1.00 } },
      { n: 'Squash i halvmåner', delta: { lidl: 2.00, rema: 1.25, kombi: 2.00 } },
      { n: 'Cherrytomater', delta: { lidl: 3.95, rema: 3.20, kombi: 3.95 } }
    ],
    rosmarin: [
      { n: 'Frisk timian', delta: { lidl: 0.00, rema: 0.00, kombi: 0.00 } },
      { n: 'Frisk salvie', delta: { lidl: 1.50, rema: 1.00, kombi: 1.50 } },
      { n: 'Tørret rosmarin', pantry: true, delta: { lidl: -3.50, rema: -5.00, kombi: -3.50 } }
    ],
    gulerod: [
      { n: 'Pastinakker', delta: { lidl: 3.50, rema: 3.00, kombi: 3.50 } },
      { n: 'Rødbeder', delta: { lidl: 1.50, rema: 1.00, kombi: 1.50 } },
      { n: 'Knoldselleri i stave', delta: { lidl: 2.50, rema: 2.00, kombi: 2.50 } }
    ],
    kylling: [
      { n: 'Kyllingeoverlår', delta: { lidl: -6.00, rema: -4.00, kombi: -4.00 } },
      { n: 'Kalkunbryst', delta: { lidl: 8.00, rema: 10.00, kombi: 8.00 } },
      { n: 'Blomkål i tykke skiver', delta: { lidl: -22.00, rema: -19.00, kombi: -20.00 } }
    ],
    bryst: [
      { n: 'Kyllingeinderfilet', delta: { lidl: 3.00, rema: -5.00, kombi: 3.00 } },
      { n: 'Kalkunstrimler', delta: { lidl: 4.00, rema: -3.00, kombi: 4.00 } },
      { n: ' Kikærter, ristede', delta: { lidl: -18.00, rema: -24.00, kombi: -18.00 } }
    ],
    salsiccia: [
      { n: 'Krydrede svinekødboller', delta: { lidl: -4.00, rema: -8.00, kombi: -4.00 } },
      { n: 'Kyllingepølse med urter', delta: { lidl: -3.00, rema: -7.00, kombi: -3.00 } },
      { n: 'Brunede champignon', delta: { lidl: -9.00, rema: -15.00, kombi: -9.00 } }
    ],
    bacon: [
      { n: 'Kalkunbacon i tern', delta: { lidl: 2.00, rema: -1.00, kombi: 2.00 } },
      { n: 'Røget skinke i strimler', delta: { lidl: 1.50, rema: -1.50, kombi: 1.50 } },
      { n: 'Ristede græskarkerner', delta: { lidl: -4.00, rema: -7.00, kombi: -4.00 } }
    ],
    floede: [
      { n: 'Madlavningsfløde 18 %', delta: { lidl: -3.30, rema: -4.00, kombi: -3.30 } },
      { n: 'Creme fraiche 18 %', delta: { lidl: -1.80, rema: -2.50, kombi: -1.80 } },
      { n: 'Havrefløde (plantebaseret)', delta: { lidl: 2.15, rema: 1.00, kombi: 2.15 } }
    ],
    grana: [
      { n: 'Vesterhavsost, revet', delta: { lidl: 3.00, rema: 4.80, kombi: 4.80 } },
      { n: 'Pecorino Romano', delta: { lidl: 4.00, rema: 5.80, kombi: 5.80 } },
      { n: 'Ristede solsikkekerner', delta: { lidl: -10.95, rema: -9.15, kombi: -9.15 } }
    ]
  };
  ITEM_SWAPS.bryst[2].n = 'Kikærter, ristede';

  function detectIngredientAllergens(ing) {
    var out = [];
    var name = String((ing && ing.n) || '').toLowerCase();
    var key = (ing && ing.key) || '';
    if (!/kokosmælk/.test(name) && !/plantebaseret|havrefløde/.test(name) &&
      (key === 'floede' || key === 'grana' || /(fløde|smør|\bmælk\b|kærnemælk|yoghurt|\bost\b|mozzarella|parmesan|grana|feta|cheddar|pecorino|creme fraiche|béchamel)/.test(name))) {
      out.push('Mælk');
    }
    if (/(^|[^a-zæøå])(æg|spejlæg|æggeblomme|remoulade|mayo|mayonnaise)($|[^a-zæøå])/.test(name)) {
      out.push('Æg');
    }
    if (/(^|[^a-zæøå])(pasta|rigatoni|spaghetti|hvedemel|\bmel\b|rugbrød|brød|fladbrød|naan|pita|tortilla|nudler|rasp|ostemadder|aftensmænd|croutoner)($|[^a-zæøå])/.test(name)) {
      out.push('Gluten');
    }
    if (!/(jordnød|peanut)/.test(name) && /(hasselnød|valnød|mandler|mandel|cashew|pinjekerner|\bnødder\b)/.test(name)) {
      out.push('Nødder');
    }
    if (/(jordnød|peanut)/.test(name)) {
      out.push('Jordnødder');
    }
    if (/(fisk|torsk|laks|makrel|rødspætte|sej|ansjos)/.test(name)) {
      out.push('Fisk');
    }
    if (/(reje|rejer|skaldyr|musling|krabbe|hummer)/.test(name)) {
      out.push('Skaldyr');
    }
    if (/(soja|tofu|edamame|tamari)/.test(name)) {
      out.push('Soja');
    }
    return out;
  }

  function applyAllergenFilter(raw, activeAllergens) {
    var chosen = Array.isArray(activeAllergens) ? activeAllergens : (setup.allergens || []);
    var chosenLower = chosen.map(function (a) { return String(a).toLowerCase(); });
    var kept = [];
    var removed = [];
    var presentSet = {};
    (raw.ingredients || []).forEach(function (ing) {
      var copy = { n: ing.n, q: ing.q, u: ing.u, key: ing.key || null };
      if (ing.pantry) copy.pantry = true;
      var tags = detectIngredientAllergens(copy);
      var hit = null;
      for (var i = 0; i < tags.length; i++) {
        if (chosenLower.indexOf(tags[i].toLowerCase()) !== -1) { hit = tags[i]; break; }
      }
      if (hit) {
        removed.push({ n: copy.n, allergen: hit });
      } else {
        kept.push(copy);
        tags.forEach(function (t) { presentSet[t] = true; });
      }
    });
    var removedSet = {};
    removed.forEach(function (r) { removedSet[r.allergen] = true; });
    var steps = (raw.steps || []).map(function (s) {
      var desc = s.d;
      if (removedSet['Mælk'] && s.dNoDairy) desc = s.dNoDairy;
      else if (removedSet['Jordnødder'] && s.dNoPeanuts) desc = s.dNoPeanuts;
      else if (removedSet['Æg'] && s.dNoEgg) desc = s.dNoEgg;
      else if (removedSet['Gluten'] && s.dNoGluten) desc = s.dNoGluten;
      return { t: s.t, d: desc, timerSec: Number(s.timerSec) || 0 };
    });
    return {
      servings: Number(raw.servings) || 4,
      ingredients: kept,
      steps: steps,
      tips: (raw.tips || []).slice(),
      allergens: Object.keys(presentSet),
      removed: removed
    };
  }

  function recipeDraft(id, opts) {
    opts = opts || {};
    var tpl = EXAMPLE_DRAFTS[id];
    if (!tpl) return null;
    var active = opts.allergens != null ? opts.allergens : (setup.allergens || []);
    return applyAllergenFilter(tpl, active);
  }

  function hasExampleDraft(id) {
    return Boolean(EXAMPLE_DRAFTS[id]);
  }

  function parseItemQty(qtyStr) {
    var m = String(qtyStr || '').trim().match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
    if (!m) return { q: 1, u: 'stk' };
    var num = Number(m[1].replace(',', '.')) || 1;
    var u = (m[2] || 'stk').trim();
    if (u === 'kg') { num = num * 1000; u = 'g'; }
    else if (u === 'l') { num = num * 1000; u = 'ml'; }
    else if (u === 'dl') { num = num * 100; u = 'ml'; }
    return { q: num, u: u || 'stk' };
  }

  /* used only when a user clicks "Skriv opskriften" on one of the 42 non-example foundation dishes */
  function synthesizeDraft(id, opts) {
    opts = opts || {};
    var ex = recipeDraft(id, opts);
    if (ex) return ex;
    var rec = recipeById(id);
    if (!rec) return null;
    var ings = [];
    (rec.offers || []).forEach(function (itemId) {
      var it = itemById(itemId);
      if (!it) return;
      var pq = parseItemQty(it.qty);
      ings.push({ n: it.name, q: pq.q, u: pq.u, key: it.id });
    });
    if (rec.ing && rec.ing.length) {
      rec.ing.forEach(function (ci) {
        var pq = parseItemQty(ci.qty);
        ings.push({ n: ci.name, q: pq.q, u: pq.u, key: null });
      });
    }
    ings.push({ n: 'Hvidløg', q: 2, u: 'fed', key: null });
    ings.push({ n: 'Olivenolie', q: 2, u: 'spsk', key: null });
    while (ings.length < 5) {
      var extraNames = [
        { n: 'Zittauerløg', q: 2, u: 'stk', key: null },
        { n: 'Citronsaft', q: 1.5, u: 'spsk', key: null },
        { n: 'Grøntsagsbouillon', q: 400, u: 'ml', key: null }
      ];
      ings.push(extraNames[ings.length % extraNames.length]);
    }
    var cookSec = Math.max(300, Math.round(((rec.minutes || 30) * 0.45) / 5) * 300);
    var raw = {
      servings: rec.servings || 4,
      ingredients: ings.slice(0, 8),
      steps: [
        { t: 'Forbered råvarerne', d: 'Skyl og klargør grøntsagerne og mål de øvrige råvarer op på køkkenbordet, så alt er klar ved komfuret.', timerSec: 0 },
        { t: 'Tilbered hovedelementet', d: 'Varm olivenolie op og tilbered hovedråvarerne til ' + rec.name.split(' med ')[0].toLowerCase() + ' ved jævn varme under omrøring.', timerSec: cookSec },
        { t: 'Smag til og anret', d: 'Tilpas krydringen med salt og peber, tag børneportionen fra som aftalt, og servér ved bordet.', timerSec: 0 }
      ],
      tips: [rec.kid || 'Tilpas krydringen ved bordet, så alle i husstanden kan være med.']
    };
    var active = opts.allergens != null ? opts.allergens : (setup.allergens || []);
    return applyAllergenFilter(raw, active);
  }

  function householdSize() {
    var n = (Number(setup.adults) || 2) + (Number(setup.kids) || 0);
    return Math.max(1, Math.min(8, n));
  }

  function scaleQty(q, u, portions, baseServings) {
    var base = Number(baseServings) || 4;
    var p = Math.max(1, Math.min(8, Number(portions) || base));
    var raw = (Number(q) || 0) * p / base;
    var unit = String(u || '').toLowerCase();
    if (unit === 'g' || unit === 'ml') {
      return Math.max(5, Math.round(raw / 5) * 5);
    }
    if (unit === 'spsk' || unit === 'tsk' || unit === 'tske') {
      return Math.max(0.5, Math.round(raw * 2) / 2);
    }
    return Math.max(0.5, Math.round(raw * 2) / 2);
  }

  function fmtQty(q, u) {
    var s = (Math.round(Number(q) * 10) / 10).toString().replace('.', ',');
    return u ? s + ' ' + u : s;
  }

  function recipePortionPrice(rec, st) {
    if (!rec || !rec.base) return 0;
    var storeKey = st || state.store || 'lidl';
    var baseServ = Number(rec.servings) || 4;
    return round2((rec.base[storeKey] || 0) / baseServ);
  }

  function recipeTotalPrice(rec, portions, swapBaseDelta, st) {
    if (!rec || !rec.base) return 0;
    var storeKey = st || state.store || 'lidl';
    var baseServ = Number(rec.servings) || 4;
    var p = Math.max(1, Math.min(8, Number(portions) || baseServ));
    var baseSum = (rec.base[storeKey] || 0) + (Number(swapBaseDelta) || 0);
    return round2(Math.max(0, baseSum * p / baseServ));
  }

  function ingredientStatus(ing) {
    var name = String((ing && ing.n) || '').toLowerCase();
    var key = (ing && ing.key) || null;
    if (ing && ing.pantry) {
      return { code: 'home', label: 'har hjemme', icon: 'check' };
    }
    for (var i = 0; i < PANTRY.length; i++) {
      var p = PANTRY[i].toLowerCase();
      if (name === p || name.indexOf(p) !== -1) {
        return { code: 'home', label: 'har hjemme', icon: 'check' };
      }
    }
    if (!isNew()) {
      if (key && itemById(key)) {
        return { code: 'list', label: 'på listen', icon: 'dot' };
      }
      var extras = state.extra || [];
      for (var j = 0; j < extras.length; j++) {
        if (String(extras[j].name || '').toLowerCase() === name) {
          return { code: 'list', label: 'på listen', icon: 'dot' };
        }
      }
    }
    return { code: 'missing', label: 'mangler', icon: 'missing' };
  }

  function ingredientSwaps(key) {
    if (!key || !ITEM_SWAPS[key]) return [];
    return ITEM_SWAPS[key].map(function (s) {
      return { n: s.n, pantry: Boolean(s.pantry), delta: { lidl: s.delta.lidl, rema: s.delta.rema, kombi: s.delta.kombi } };
    });
  }

  function allergenNoticeText(removed) {
    if (!removed || !removed.length) return '';
    var names = [];
    var allergens = [];
    removed.forEach(function (r) {
      var n = String(r.n || '').toLowerCase();
      var a = String(r.allergen || '').toLowerCase();
      if (n && names.indexOf(n) === -1) names.push(n);
      if (a && allergens.indexOf(a) === -1) allergens.push(a);
    });
    var joinDa = function (arr) {
      if (arr.length <= 1) return arr[0] || '';
      return arr.slice(0, -1).join(', ') + ' og ' + arr[arr.length - 1];
    };
    var alWord = allergens.length > 1 ? ' er husstandens allergener' : ' er husstandens allergen';
    return 'Fjernet: ' + joinDa(names) + ' — ' + joinDa(allergens) + alWord + '. Trinnene er skrevet uden.';
  }

  function foundationIngredients(rec) {
    if (!rec) return [];
    var list = [];
    (rec.offers || []).forEach(function (itemId) {
      var it = itemById(itemId);
      if (!it) return;
      var pq = parseItemQty(it.qty);
      list.push({ n: it.name, q: pq.q, u: pq.u, key: it.id });
    });
    if (rec.ing && rec.ing.length) {
      rec.ing.forEach(function (ci) {
        var pq = parseItemQty(ci.qty);
        list.push({ n: ci.name, q: pq.q, u: pq.u, key: null });
      });
    }
    if (!list.length) {
      list.push({ n: 'Olivenolie', q: 2, u: 'spsk', key: null });
      list.push({ n: 'Hvidløg', q: 2, u: 'fed', key: null });
      list.push({ n: 'Salt & peber', q: 1, u: 'tsk', key: null });
    }
    return list;
  }

  function weekContextStats() {
    var adults = Number(setup.adults) || 2;
    var kids = Number(setup.kids) || 0;
    var houseShort = adults + (adults === 1 ? ' voksen' : ' voksne') +
      (kids ? ' + ' + kids + (kids === 1 ? ' barn' : ' børn') : '');
    var pantryCount = PANTRY.length;
    var listCount = isNew() ? 0 : (ITEMS.length + ((state.extra && state.extra.length) || 0));
    var offerCount = flyersLive()
      ? ITEMS.filter(function (it) { return it.tag === 'AVISTILBUD' || it.tag === 'PRISBOG'; }).length
      : 0;
    return {
      adults: adults,
      kids: kids,
      houseShort: houseShort,
      pantryCount: pantryCount,
      listCount: listCount,
      offerCount: offerCount,
      summary: houseShort + ' · ' + pantryCount + ' varer hjemme · ' + listCount + ' varer på listen · ' + offerCount + ' tilbud i denne uge'
    };
  }

  /* ───────── Coach example answers (prototype only: example model output, not shipped content) ───────── */
  var COACH_STORE_KEY = 'gaffel-coach-edits-v1';
  var memCoachEdits = {};
  /* if the demo week in localStorage was cleared by reset(), clear persisted coach recipe edits too */
  if (!read(keyOf(state.week))) write(COACH_STORE_KEY, null);
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('#resetDemo')) {
      memCoachEdits = {};
      try { window.localStorage.removeItem(COACH_STORE_KEY); } catch (err) { /* ignore */ }
    }
  });

  function readCoachEdits() {
    var saved = read(COACH_STORE_KEY);
    return (saved && typeof saved === 'object') ? saved : memCoachEdits;
  }
  function writeCoachEdits(all) {
    memCoachEdits = all;
    write(COACH_STORE_KEY, all);
  }
  function cloneRawDraft(tpl) {
    return {
      servings: Number(tpl.servings) || 4,
      ingredients: (tpl.ingredients || []).map(function (ing) {
        var c = { n: ing.n, q: ing.q, u: ing.u, key: ing.key || null };
        if (ing.pantry) c.pantry = true;
        return c;
      }),
      steps: (tpl.steps || []).map(function (s) {
        var c = { t: s.t, d: s.d, timerSec: Number(s.timerSec) || 0 };
        if (s.dNoDairy) c.dNoDairy = s.dNoDairy;
        if (s.dNoPeanuts) c.dNoPeanuts = s.dNoPeanuts;
        if (s.dNoEgg) c.dNoEgg = s.dNoEgg;
        if (s.dNoGluten) c.dNoGluten = s.dNoGluten;
        return c;
      }),
      tips: (tpl.tips || []).slice(),
      swapDelta: Number(tpl.swapDelta) || 0,
      minutes: tpl.minutes ? Number(tpl.minutes) : null,
      updatedByCoach: Boolean(tpl.updatedByCoach)
    };
  }
  function baseRawDraft(id) {
    if (EXAMPLE_DRAFTS[id]) return cloneRawDraft(EXAMPLE_DRAFTS[id]);
    var rec = recipeById(id);
    if (!rec) return null;
    var ings = [];
    (rec.offers || []).forEach(function (itemId) {
      var it = itemById(itemId);
      if (!it) return;
      var pq = parseItemQty(it.qty);
      ings.push({ n: it.name, q: pq.q, u: pq.u, key: it.id });
    });
    if (rec.ing && rec.ing.length) {
      rec.ing.forEach(function (ci) {
        var pq = parseItemQty(ci.qty);
        ings.push({ n: ci.name, q: pq.q, u: pq.u, key: null });
      });
    }
    ings.push({ n: 'Hvidløg', q: 2, u: 'fed', key: null });
    ings.push({ n: 'Olivenolie', q: 2, u: 'spsk', key: null });
    while (ings.length < 5) {
      var extraNames = [
        { n: 'Zittauerløg', q: 2, u: 'stk', key: null },
        { n: 'Citronsaft', q: 1.5, u: 'spsk', key: null },
        { n: 'Grøntsagsbouillon', q: 400, u: 'ml', key: null }
      ];
      ings.push(extraNames[ings.length % extraNames.length]);
    }
    var cookSec = Math.max(300, Math.round(((rec.minutes || 30) * 0.45) / 5) * 300);
    return {
      servings: rec.servings || 4,
      ingredients: ings.slice(0, 8),
      steps: [
        { t: 'Forbered råvarerne', d: 'Skyl og klargør grøntsagerne og mål de øvrige råvarer op på køkkenbordet, så alt er klar ved komfuret.', timerSec: 0 },
        { t: 'Tilbered hovedelementet', d: 'Varm olivenolie op og tilbered hovedråvarerne til ' + rec.name.split(' med ')[0].toLowerCase() + ' ved jævn varme under omrøring.', timerSec: cookSec },
        { t: 'Smag til og anret', d: 'Tilpas krydringen med salt og peber, tag børneportionen fra som aftalt, og servér ved bordet.', timerSec: 0 }
      ],
      tips: [rec.kid || 'Tilpas krydringen ved bordet, så alle i husstanden kan være med.'],
      swapDelta: 0,
      minutes: null,
      updatedByCoach: false
    };
  }
  function getCoachEdit(week, recId) {
    var all = readCoachEdits();
    var wk = String(week || state.week);
    return (all[wk] && all[wk][recId]) ? cloneRawDraft(all[wk][recId]) : null;
  }
  function setCoachEdit(week, recId, rawEdit) {
    var all = readCoachEdits();
    var wk = String(week || state.week);
    if (!all[wk]) all[wk] = {};
    if (!rawEdit) {
      delete all[wk][recId];
    } else {
      all[wk][recId] = cloneRawDraft(rawEdit);
    }
    writeCoachEdits(all);
  }
  function coachRawDraft(recId) {
    var saved = getCoachEdit(state.week, recId);
    if (saved) return saved;
    return baseRawDraft(recId);
  }
  function coachDraft(recId, opts) {
    opts = opts || {};
    var raw = coachRawDraft(recId);
    if (!raw) return null;
    var active = opts.allergens != null ? opts.allergens : (setup.allergens || []);
    var filtered = applyAllergenFilter(raw, active);
    filtered.swapDelta = Number(raw.swapDelta) || 0;
    filtered.minutes = raw.minutes || null;
    filtered.updatedByCoach = Boolean(raw.updatedByCoach);
    return filtered;
  }
  function coachMinutesOf(rec) {
    if (!rec) return 0;
    var saved = getCoachEdit(state.week, rec.id);
    return (saved && saved.minutes) ? Number(saved.minutes) : Number(rec.minutes) || 0;
  }
  function coachProvenance(rec) {
    var m = rec ? offerMatches(rec).length : 0;
    var count = m || weekContextStats().offerCount;
    return 'Coachen · ud fra din opskrift' + (count ? ' og ' + count + ' tilbud' : '');
  }
  function otherDishFor(curDish) {
    var order = ['fre', 'tor', 'tir', 'man'];
    for (var i = 0; i < order.length; i++) {
      if (!curDish || order[i] !== curDish.key) {
        var found = DISHES.filter(function (d) { return d.key === order[i]; })[0];
        if (found && !state.lock[found.id]) return found;
      }
    }
    return DISHES.filter(function (d) { return !curDish || d.key !== curDish.key; })[0] || DISHES[3];
  }
  function findMissingIng(raw) {
    if (!raw || !raw.ingredients) return null;
    for (var i = 0; i < raw.ingredients.length; i++) {
      if (ingredientStatus(raw.ingredients[i]).code === 'missing') return raw.ingredients[i];
    }
    return null;
  }
  function findTimedStepIdx(raw, preferIdx) {
    if (!raw || !raw.steps || !raw.steps.length) return 0;
    if (preferIdx != null && raw.steps[preferIdx] && Number(raw.steps[preferIdx].timerSec) > 0) return preferIdx;
    for (var i = 0; i < raw.steps.length; i++) {
      if (Number(raw.steps[i].timerSec) > 0) return i;
    }
    return preferIdx != null ? preferIdx : Math.min(1, raw.steps.length - 1);
  }
  /* context-specific suggestions (always <= 3) */
  function coachPromptsFor(ctx) {
    var rec = ctx.rec, raw = coachRawDraft(rec && rec.id), dishObj = ctx.dish;
    var target = otherDishFor(dishObj);
    var targetDay = target ? target.dayFull.toLowerCase() : 'fredag';
    var hasDairy = raw && raw.ingredients.some(function (x) { return x.key === 'floede' || /fløde/i.test(x.n); });
    if (!ctx.isCook) {
      return [
        hasDairy ? 'Kan jeg bruge mindre fløde?' : 'Kan jeg bytte en ingrediens til noget lettere?',
        hasDairy ? 'Skal jeg købe mere fløde?' : 'Mangler jeg noget på indkøbslisten?',
        'Kan vi flytte retten til ' + targetDay + '?'
      ].slice(0, 3);
    }
    var idx = Number(ctx.stepIndex) || 0;
    var st = (raw && raw.steps && raw.steps[idx]) || { timerSec: 0 };
    if (idx === 0) {
      return [
        hasDairy ? 'Skal jeg købe mere fløde?' : 'Mangler jeg noget på indkøbslisten?',
        hasDairy ? 'Kan jeg bruge mindre fløde?' : 'Kan jeg røre en klat smør i til sidst?',
        'Kan vi flytte retten til ' + targetDay + '?'
      ].slice(0, 3);
    }
    if (Number(st.timerSec) >= 600 || idx === 1) {
      return [
        rec && rec.id === 'r-kartoffelsuppe' ? 'Hvor længe skal den simre?' : 'Kan dette trin gøres hurtigere?',
        hasDairy ? 'Kan jeg bruge mindre fløde?' : 'Kan jeg røre en klat smør i til sidst?',
        rec && rec.id === 'r-kartoffelsuppe' ? 'Hvorfor bliver suppen grynet?' : 'Mangler jeg noget på indkøbslisten?'
      ].slice(0, 3);
    }
    return [
      rec && rec.id === 'r-kartoffelsuppe' ? 'Hvorfor bliver suppen grynet?' : 'Kan jeg røre en klat smør i til sidst?',
      hasDairy ? 'Kan jeg bruge mindre fløde?' : 'Kan dette trin gøres hurtigere?',
      'Kan vi flytte retten til ' + targetDay + '?'
    ].slice(0, 3);
  }

  /* prototype only: example model output, not shipped content */
  function coachBuildSpec(query, ctx) {
    var q = String(query || '').trim().toLowerCase();
    var rec = ctx.rec, dishObj = ctx.dish;
    var raw = coachRawDraft(rec.id);
    var target = otherDishFor(dishObj);
    var targetDay = target.dayFull.toLowerCase();

    /* 4. Move dish to another weekday */
    if (/flyt|anden dag|mandag|tirsdag|torsdag|fredag|ugedag|aften/.test(q) && !/hurtig/.test(q)) {
      var otherRec = dayRecipe(target);
      var lockNote = state.lock[dishObj.id]
        ? ' ' + dishObj.dayFull + ' er låst af ' + state.lock[dishObj.id] + ' — jeg låser den op, hvis du bytter.'
        : '';
      return {
        kind: 'move-day',
        targetKey: target.key,
        text: 'Du kan bytte ' + dishObj.dayFull.toLowerCase() + ' og ' + targetDay + ', så ' +
          rec.name.split(' med ')[0].toLowerCase() + ' lander ' + targetDay + ' og ' +
          otherRec.name.split(' med ')[0].toLowerCase() + ' tager ' + dishObj.dayFull.toLowerCase() + '.' + lockNote,
        actionLabel: 'Byt ' + dishObj.dayFull.toLowerCase() + ' og ' + targetDay
      };
    }

    /* 3. Add missing/extra item to shopping list */
    if (/køb|mere fløde|mangler|indkøbsliste|liste|bouillon|ekstra/.test(q)) {
      var miss = findMissingIng(raw);
      if (miss) {
        var qtyTxt = fmtQty(miss.q, miss.u);
        var lead = /fløde/.test(q)
          ? 'Din ½ l piskefløde på listen rækker til både suppen og fredagens pasta. Til gengæld står ' + miss.n.toLowerCase() + ' (' + qtyTxt + ') som mangler.'
          : miss.n + ' (' + qtyTxt + ') står som mangler i opskriften og er ikke i dit basislager.';
        return {
          kind: 'add-list',
          itemName: miss.n,
          itemQty: qtyTxt + ' · tilføjet af coachen',
          dept: /fløde|mælk|smør|ost|æg/i.test(miss.n) ? 'mejeri' : 'groent',
          text: lead + ' Jeg kan lægge den på indkøbslisten med mærket tilføjet af coachen.',
          actionLabel: 'Tilføj ' + miss.n.toLowerCase() + ' til listen'
        };
      }
      return {
        kind: 'add-list',
        itemName: 'Piskefløde, ekstra',
        itemQty: '2,5 dl · tilføjet af coachen',
        dept: 'mejeri',
        text: 'Alle opskriftens faste varer er dækket, men jeg kan lægge en ekstra karton fløde (2,5 dl) på indkøbslisten for en sikkerheds skyld.',
        actionLabel: 'Tilføj ekstra fløde til listen'
      };
    }

    /* 2. Adjust step time or amount */
    if (/simr|hvor længe|hurtig|kort|min\b|tid|trin/.test(q)) {
      var sIdx = findTimedStepIdx(raw, ctx.isCook ? ctx.stepIndex : null);
      var st = raw.steps[sIdx] || raw.steps[0];
      var curMin = st.timerSec ? Math.round(st.timerSec / 60) : 15;
      var nextMin = Math.max(4, curMin >= 15 ? curMin - 3 : curMin - 2);
      var newDesc = rec.id === 'r-kartoffelsuppe' && sIdx === 1
        ? 'Skær kartoflerne i små tern på 1 cm. Varm olivenolie op, vend porrer og hvidløg i 3 minutter uden farve, hæld kartofler og bouillon ved, og lad det simre i ' + nextMin + ' minutter under låg.'
        : st.d.replace(/\b\d+\s*minutter\b/i, nextMin + ' minutter') + (/minutter/i.test(st.d) ? '' : ' Kør ved jævn varme i ' + nextMin + ' minutter.');
      return {
        kind: 'edit-step',
        stepIndex: sIdx,
        nextTimerSec: nextMin * 60,
        nextDesc: newDesc,
        deltaMin: nextMin - curMin,
        text: 'Skærer du i mindre stykker, kan trin ' + (sIdx + 1) + ' klares på ' + nextMin + ' min i stedet for ' + curMin + ' min uden at gå ud over konsistensen.',
        actionLabel: 'Sæt trin ' + (sIdx + 1) + ' ned til ' + nextMin + ' min'
      };
    }

    /* Grainy soup / butter finish (also tests dairy allergen guard on any dish) */
    if (/grynet|smør|creme fraiche|blank|cremet/.test(q)) {
      return {
        kind: 'add-dairy-ing',
        ing: { n: 'Smør', q: 25, u: 'g', key: null },
        text: 'Suppen bliver grynet, hvis kartoflerne koges buldrende eller blendes for længe på fuld kraft. Blend kort ved lav hastighed — en kold smørklat til sidst samler den, uden at ændre totalprisen.',
        actionLabel: 'Tilføj 25 g smør til opskriften'
      };
    }

    /* 1. Swap ingredient (default: fløde -> madlavningsfløde 18 % or first priced ingredient) */
    var flIdx = -1;
    for (var i = 0; i < raw.ingredients.length; i++) {
      if (raw.ingredients[i].key === 'floede' || /fløde/i.test(raw.ingredients[i].n)) { flIdx = i; break; }
    }
    if (flIdx !== -1) {
      var curIng = raw.ingredients[flIdx];
      var nextQty = Math.max(100, Math.round(curIng.q * 0.8));
      var swapInfo = ITEM_SWAPS.floede && ITEM_SWAPS.floede[0];
      var dPrice = swapInfo ? (swapInfo.delta[state.store] || 0) : 0;
      return {
        kind: 'swap-ing',
        ingIndex: flIdx,
        nextIng: { n: 'Madlavningsfløde 18 %', q: nextQty, u: curIng.u, key: 'floede' },
        baseDelta: dPrice,
        text: 'Du kan skifte ' + curIng.n.toLowerCase() + ' (' + fmtQty(curIng.q, curIng.u) + ') til madlavningsfløde 18 % (' + fmtQty(nextQty, curIng.u) + '). Varen har en pris i prisbogen (' + diff(dPrice) + ' på grundprisen), så opskriftens total opdateres.',
        actionLabel: 'Byt fløde til madlavningsfløde'
      };
    }
    /* Fallback swap on non-dairy recipes: swap first ingredient or add dairy if asked about milk/fløde */
    if (/fløde|mælk|ost/.test(q)) {
      return {
        kind: 'add-dairy-ing',
        ing: { n: 'Madlavningsfløde 18 %', q: 150, u: 'ml', key: 'floede' },
        baseDelta: 0,
        text: 'Retten er skrevet uden fløde, men du kan afrunde saucen med 150 ml madlavningsfløde 18 % til sidst.',
        actionLabel: 'Tilføj madlavningsfløde 18 %'
      };
    }
    var swIdx = 0;
    for (var k = 0; k < raw.ingredients.length; k++) {
      if (raw.ingredients[k].key && ITEM_SWAPS[raw.ingredients[k].key]) { swIdx = k; break; }
    }
    var orig = raw.ingredients[swIdx];
    var cand = (orig && orig.key && ITEM_SWAPS[orig.key] && ITEM_SWAPS[orig.key][0]) || null;
    if (cand) {
      var cd = cand.delta[state.store] || 0;
      return {
        kind: 'swap-ing',
        ingIndex: swIdx,
        nextIng: { n: cand.n, q: orig.q, u: orig.u, key: orig.key, pantry: Boolean(cand.pantry) },
        baseDelta: cd,
        text: 'Du kan bytte ' + orig.n.toLowerCase() + ' til ' + cand.n.toLowerCase() + '. Varen har pris i prisbogen (' + diff(cd) + ' på grundprisen), så totalen følger med.',
        actionLabel: 'Byt til ' + cand.n.toLowerCase()
      };
    }
    return {
      kind: 'swap-ing',
      ingIndex: 0,
      nextIng: { n: orig.n + ' (finthakket)', q: orig.q, u: orig.u, key: orig.key },
      baseDelta: 0,
      text: 'Vi kan finthakke ' + orig.n.toLowerCase() + ' til kortere tilberedning — varen har ingen prisforskel, så totalen er uændret.',
      actionLabel: 'Opdatér ingredienslinjen'
    };
  }

  /* Del C: Copilot recipe edit for Thursday's dish */
  function coachThursdayRecipeAction() {
    var d = dish(3);
    var rec = dayRecipe(d);
    var curMin = coachMinutesOf(rec);
    var existing = getCoachEdit(state.week, rec.id);
    if (existing && existing.updatedByCoach) {
      return {
        alreadyEdited: true,
        rec: rec,
        minutes: curMin,
        restore: function () {
          setCoachEdit(state.week, rec.id, null);
          commit();
        }
      };
    }
    var raw = baseRawDraft(rec.id);
    var targetMin = Math.max(25, (Number(rec.minutes) || 60) - 20);
    return {
      alreadyEdited: false,
      rec: rec,
      minutes: curMin,
      targetMinutes: targetMin,
      apply: function () {
        var next = cloneRawDraft(raw);
        if (next.ingredients[0]) {
          next.ingredients[0].n = /kylling/i.test(next.ingredients[0].n)
            ? 'Hel kylling, parteret i 6 stykker'
            : next.ingredients[0].n + ' (i mindre stykker)';
        }
        if (next.steps[0]) {
          next.steps[0].d = 'Klip rygsøjlen af kyllingen og del den i bryst og lår. Vend rosmarin-kartoflerne med olivenolie i bradepanden, og snit hvidkålen fint.';
        }
        var tIdx = findTimedStepIdx(next, 1);
        if (next.steps[tIdx]) {
          next.steps[tIdx].t = 'Steg kyllingestykker og kartofler samlet';
          next.steps[tIdx].d = 'Læg de udskårne kyllingestykker direkte oven på kartoflerne og steg ved 210 °C varmluft i 20 minutter, til skindet er sprødt.';
          next.steps[tIdx].timerSec = 1200;
        }
        next.minutes = targetMin;
        next.updatedByCoach = true;
        setCoachEdit(state.week, rec.id, next);
        commit();
      }
    };
  }

  var coachApi = {
    rawDraft: coachRawDraft,
    baseRawDraft: baseRawDraft,
    draft: coachDraft,
    getEdit: getCoachEdit,
    setEdit: setCoachEdit,
    minutesOf: coachMinutesOf,
    provenance: coachProvenance,
    promptsFor: coachPromptsFor,
    buildSpec: coachBuildSpec,
    thursdayAction: coachThursdayRecipeAction
  };
  /* ───────── /Coach example answers ───────── */

  var G = window.Gaffel = {
    RM: RM, $: $, $$: $$, fmt: fmt, diff: diff, esc: esc, round2: round2, icon: icon,
    STORES: STORES, FLYERS: FLYERS, WEEKS: WEEKS, WEEK_NOS: WEEK_NOS, DAYS: DAYS, STATUS: STATUS, NEWS: NEWS,
    DISHES: DISHES, ITEMS: ITEMS, DEPTS: DEPTS, PANTRY: PANTRY,
    RECIPES: RECIPES, CATS: CATS, CAT_ORDER: CAT_ORDER, PROTEINS: PROTEINS, CUISINES: CUISINES, DIFFS: DIFFS, SEASONS: SEASONS,
    save: save, commit: commit, on: on, paint: paint,
    dish: dish, opt: opt, priceOf: priceOf, total: total, saving: saving, savingLabel: savingLabel, savingNote: savingNote,
    lockedCount: lockedCount, status: status, itemPrice: itemPrice, priceAttrs: priceAttrs, shown: function (k) { return shown[k]; },
    isNew: isNew, weekStatusOf: weekStatusOf, setWeek: setWeek, startWeek: startWeek, quickStart: quickStart, defaultStores: defaultStores,
    saveSetup: saveSetup, household: household,
    setNum: setNum, scramble: scramble, toast: toast, setStore: setStore, lockWeek: lockWeek, observe: observe,
    /* opskriftsbank */
    allRecipes: allRecipes, ownRecipes: ownRecipes, recipeById: recipeById, deleteOwn: deleteOwn, isVeg: isVeg,
    dayRecipe: dayRecipe, dayName: dayName, weekRecipes: weekRecipes, offerMatches: offerMatches, saveOf: saveOf,
    kidFriendly: kidFriendly, balanceOf: balanceOf, balanceHtml: balanceHtml, altsFor: altsFor,
    chooseRecipe: chooseRecipe, resetRecipe: resetRecipe, setDayRecipe: setDayRecipe, lockedNote: lockedNote,
    cookingDays: cookingDays, searchRecipes: searchRecipes, flyersLive: flyersLive,
    buildPlan: buildPlan, applyPlan: applyPlan, planStats: planStats, askDay: askDay, openRecipeForm: openRecipeForm,
    loader: loader,
    /* opskriftsvisning og madlavningstilstand */
    recipeDraft: recipeDraft, hasExampleDraft: hasExampleDraft, synthesizeDraft: synthesizeDraft,
    householdSize: householdSize, scaleQty: scaleQty, fmtQty: fmtQty,
    recipePortionPrice: recipePortionPrice, recipeTotalPrice: recipeTotalPrice,
    ingredientStatus: ingredientStatus, ingredientSwaps: ingredientSwaps,
    allergenNoticeText: allergenNoticeText, foundationIngredients: foundationIngredients,
    weekContextStats: weekContextStats, detectIngredientAllergens: detectIngredientAllergens,
    applyAllergenFilter: applyAllergenFilter, coach: coachApi
  };
  /* state and setup are replaced on week switch and reset, so they are read through getters */
  Object.defineProperty(G, 'state', { get: function () { return state; } });
  Object.defineProperty(G, 'setup', { get: function () { return setup; } });

  buildChrome();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
