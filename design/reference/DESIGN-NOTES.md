# gaffel. — uge 45 · 46 · 47

Five standalone screens for a Danish meal-plan, offer and receipt tool for one household (2 adults + Sommer, 8600 Silkeborg). Open any file directly; they share one stylesheet, one script and one state, and each week keeps its own record.

| Screen | File | What it is |
|---|---|---|
| 1 · Weekly overview | `index.html` | Terracotta hero with the 17vw wordmark, three-line headline, tilted week card, metrics, store duel, the four dishes, week balance meter, generator row, Copilot entry, dark ticker. A fresh week shows an empty state instead |
| 2 · Ugestart | `ugestart.html` | Four steps for a new week: Ugen → Butikker & aviser → Læs aviser → Forslag, ending in a locked week and the shopping list |
| 3 · Opskrifter | `opskrifter.html` | The searchable bank: 48 recipes plus your own, typeahead with a mono status line, category/quick chips, offer badges, "Vælg til en dag", "Vis flere" |
| 4 · Inspiration | `inspiration.html` | Editorial gallery over the same bank: giant hero, "Vis noget andet", ten category bands with large typographic cards, season and mood chips |
| 5 · Shopping & receipt | `shopping.html` | Shopping list (55%) with basket bar and departments, receipt reconciliation (45%) |
| 6 · Quick Setup | `setup.html` | Household & child filter → stores & postcode → AI engine and protein direction, with a completion state |
| 7 · Copilot | `copilot.html` | Conversation next to the live week; suggestions can be applied to the plan, and "Find en ret i banken" searches the same 48 recipes |

Shared files: `assets/gaffel.css` (tokens + components), `assets/gaffel.js` (data, per-week state, motion, nav/footer), `assets/lenis.min.js` (Lenis 1.1.14, vendored). Fonts load from Google Fonts and need a network connection; without it the stacks fall back to system serif/sans/mono.

## Direction

Editorial fashion layout on warm colour fields, taken from the five references: one saturated terracotta field with dark type (monte, touchy coffee), a giant brand mark closing the page (Cà Phê Roasters), a floating pill navigation (nunc.), and sparse hand-drawn food line work (allO, monte). Containers have no borders; structure comes from 1px rules, whitespace and type size.

## Tokens (all in `:root` of `assets/gaffel.css`)

**Colour**

| Token | Value | Use |
|---|---|---|
| `--chalk` | `#F3EEE5` | Page ground, text on dark fields |
| `--paper` | `#FBF8F3` | Raised surfaces: nav pill, week card, receipt, active setup step |
| `--espresso` / `--ink` | `#21140E` | Text, dark fields, primary buttons |
| `--ink-2` | `#64534A` | Secondary text |
| `--terra` | `#B8492C` | Hero and footer field, primary accent, Thursday |
| `--clay` | `#8C3320` | Errors and receipt deviation |
| `--sage` | `#55694C` | Locked, validated, cheaper, Monday |
| `--ochre` / `--ochre-ink` | `#B9852A` / `#7F560B` | Offers, more expensive, Tuesday |
| `--blue` | `#4A657D` | Price-book tag, Friday |
| `--*-tint` | terra/sage/ochre/blue/clay tints | Chip backgrounds |
| `--line` / `--line-inv` | ink 16% / chalk 24% | 1px rules on light / dark |

**Type** — Instrument Serif (wordmark, headlines, dish names), Schibsted Grotesk (UI and body), IBM Plex Mono (all numbers and labels).

| Token | Value |
|---|---|
| `--fs-label` | 12px mono, uppercase, .08em |
| `--fs-small` / `--fs-body` / `--fs-lead` | 14 / 17 / 20px |
| `--fs-dish` | clamp(30px, 3.6vw, 60px) |
| `--fs-h2` | clamp(40px, 5.6vw, 96px) |
| `--fs-hero` | clamp(44px, 6.4vw, 112px) |
| `--fs-mark` | 17vw |

**Spacing** — `--s1…--s10` = 4, 8, 12, 16, 24, 32, 48, 64, 96, 128px; `--gutter` = clamp(20px, 5vw, 96px).

**Shape & depth** — `--r-pill` 999px, `--r-field` 28px, `--r-soft` 20px, `--r-small` 12px; `--shadow` (floating surfaces), `--shadow-lift` (hover). Depth is shown with shadow only.

**Motion**

| Token | Value | Use |
|---|---|---|
| `--ease` | cubic-bezier(.16,1,.3,1) | Entrances |
| `--ease-in` | cubic-bezier(.7,0,.84,0) | Exits |
| `--ease-back` | cubic-bezier(.34,1.56,.64,1) | Reference curve; count-up overshoot is computed in JS |
| `--t-fast` / `--t-ui` | 180 / 280ms | Colour and small interactions |
| `--t-reveal` / `--t-mask` | 700 / 900ms | `.reveal`, mask-reveal |
| `--stagger` / `--intro-step` | 60 / 80ms | List stagger, page-load order |
| — | 800ms scramble · 560ms count-up · 260ms store recalc · 600ms news recalc and scan · 700ms shimmer · 1.2s dots · 36s marquee | Timed pieces |

`prefers-reduced-motion: reduce` turns off Lenis, mask-reveals, scramble, scroll-fill, parallax, count-up, stagger, marquee and scan; colour and opacity transitions remain.

## Components

- **Pill navigation** — brand, screen links, store menu (Lidl / REMA 1000 / Kombi), week switcher with status dots, and a contextual CTA ("Start ugen" / "Lås ugens madplan" / "Uge låst · åbn indkøb"); collapses to a menu panel below 1024px
- **Buttons** `.btn` (`--ink`, `--terra`, `--chalk`, `--line`, `--small`) and text link `.link`
- **Chip** `.chip[data-tone]` — status always written out, colour secondary
- **Hero** — wordmark, rotated mono vignette, mask-reveal headline with drawn underline
- **Week card** `.week` — four rows, lock progress, −1.5° rotation, parallax; four dashed slots on a fresh week
- **Metric strip** `.stats` — micro-bars and self-drawing donut; `—` and "Ugen er ikke startet" when the week is new
- **Store duel strip** `.duel` + segmented control `.seg`; muted "Ingen priser endnu" on a fresh week
- **Dish row** `.dish` — drop cap, accent rule, status chip, dish name, "Til Sommer" note, line drawing, price, lock / swap; alternatives list `.alts`, now one candidate per category with a category label, an offer chip, plus "Skriv din egen ret"
- **Balance meter** `.balance` — one mono line under the week card (`2 kød · 1 fisk · 1 vegetar` in sage, or the break in ochre with a sentence); recalculated on every pick and swap, also in Ugestart step 04
- **Generator row** `.genrow` — "Foreslå ugens retter", "Overrask mig", "Ud fra avisen" and a link into the bank
- **Bank row** `.brow` — drop cap in the category accent, Instrument Serif name, mono labels, "Til Sommer" note, offer badge with the saving, price and the row's actions; own recipes sit in a "Dine egne retter" block above the list
- **Filter chips** `.chipbtn` — 44px targets, `aria-pressed`, dark fill when active
- **Inspiration card** `.icard` — big serif name, drop cap, mono meta, one character line ("Kartofler, porrer, bacon — billigst hos Lidl"), price and "Tilføj til ugen"; spotlight `.spot` in the hero for "Vis noget andet"
- **Dialogs** `dialog.dlg` — shared modal for the day picker (`.daychips`) and the own-recipe form (`.dlg__grid`, dynamic `.ingrow` ingredient rows, "Egen" badge afterwards)
- **News banner** `.news` — slim dark strip under the nav on a locked week, with "Genberegn ugen"
- **Week switcher** `.wk` — previous/next arrows, one button per visible week, status dot (locked = sage, draft = ochre half, new = hollow) and a text label
- **Ugestart step** `.step` (`.steps--week`) — numbered head, summary, body, nav; inactive bodies hidden, active step widens and lifts
- **Week picker** `.weekpick`, **day chips** `.daychip`, **flyer option** `.opt` with per-store avis status, **read progress list** `.reads` (hentet / tilbud / datoer per store), **suggestion row** `.sugg` with "Behold" / "Skift", **basket estimate** `.estimate`
- **Prompt list** `.prompts`, **marquee**, **footer** with oversized wordmark
- **Basket bar**, **department** `.dept` (collapsible), **item row** with draw-in check, **add row**
- **Receipt** — dropzone, scan stage, allocation lines, split bar, total field
- **Copilot** — context list, message bubbles, thinking dots, composer
- **Toast**

## Recipe bank and the rules behind it

`RECIPES` in `assets/gaffel.js` holds 48 recipes: `id, name, cat, protein, cuisine, minutes, difficulty, season[], kid, offers[], base{lidl,rema,kombi}, custom`. All ten categories, five cuisines, three difficulties and four seasons are covered, with burgers, pizzas, fish and vegetarian dishes well represented; ten anchor dishes are fixed by name so search and filters have known answers. Your own recipes live in `gaffel-egne-reter` with `custom: true` and are merged in by `allRecipes()`.

Prices stay honest: the four week slots keep their own `base` and `opts`, so the demo week still sums to 198,35 / 234,80 / 189,90. Choosing a recipe writes `state.recipe[day]` and `priceOf()` reads that recipe's `base` instead — an override, not a mutation of the demo data.

- `balanceOf(plan)` — max 1 soup, max 2 per protein, max 2 per category, max 2 per cuisine, max 2 oven/pot dishes in a row, at least 1 vegetarian; returns the distribution, every break with a Danish sentence, and an `ok` flag.
- `buildPlan(mode)` — `foreslaa` (flyer match weighted highest, then protein preference, then alphabetical), `overrask` (same rules, random order) and `avis` (only dishes with a live flyer match). Honours `state.days`, the protein direction and the avoid list from Setup.
- `offerMatches()` / `saveOf()` — a recipe's `offers` are matched against `ITEMS` tags and the stores whose flyer is live this week; the badge shows the actual Lidl/REMA gap.
- `altsFor(d)` — swap suggestions spread across at least three categories, never four variants of the same dish.

## Interactions that work

- **Skift ret** — row collapses into three alternatives with price difference (ochre = dearer, sage = cheaper); choosing counts the price up from old to new and updates week card, metrics, duel, nav and ticker. Locked dishes must be unlocked first. The offer chip is tied to the day's offer date, not to the chosen variant.
- **Store switch** (nav menu or duel strip) — sets `data-store` on `<body>`, shows "Genberegner…" for 260ms, then every `data-price-lidl/rema/kombi` value jumps to the new price and a toast confirms. Kombi turns the shopping list into two columns (Lidl + REMA 1000). Every count-up also finishes on a timer, so the final value lands within 900ms even when animation frames are throttled.
- **Sparing** — always measured against REMA 1000: Lidl shows 36,45 kr "ved at handle i Lidl", Kombi shows the REMA-minus-Kombi gap "ved at dele kurven", and REMA shows "Du handler i REMA 1000" at 0,00 kr.
- **Week switcher** — `‹ Uge 45 · Uge 46 ›` with a status dot per week; switching reloads that week's state and repaints every screen.
- **Ugestart** — a fresh week opens on the next unstarted week. Step 01 picks the week, 3–7 evenings and shows the household; step 02 picks stores and their flyer status (live / kommer søndag / ingen avis) with postcode and "Husk disse butikker"; step 03 ticks each store through hentet → tilbud → datoer as a progress list; step 04 shows four draft suggestions with "Behold" / "Skift", a basket estimate, and locks the week into `shopping.html`.
- **Start ugen / Kør med sidste uges butikker** — the empty state's primary CTA opens Ugestart; the text link starts the week immediately with the previous week's stores.
- **Ny avis** — on a week with a pending flyer, a banner offers "Genberegn ugen"; a 600ms recalculation drops the REMA prices on three dishes (22,10 kr) and toasts the result.
- **Lock** — per dish, or the whole week from the nav.
- **Shopping list** — check items, collapse departments, "Har hjemme" starts closed, add and remove your own items; the basket bar follows.
- **Receipt** — drop or pick a file (or use the example), preview, scan line, 14 lines fade in, "Sum valideret" chip; move a line between Madplan and Diverse or change the receipt total to get the clay deviation chip.
- **Setup** — steppers, validation on blur and on next, step navigation, loading and completion state; household, stores, AI engine, protein direction and the avoid list are stored and read by every screen and by the generator.
- **Opskriftsbanken** — typing filters after 200ms and the mono line goes from `søger i 48 opskrifter …` to `N resultater for "…"`; a miss offers "Skriv din egen ret". Chips combine with the search. "Vælg til en dag" opens the shared day picker and replaces that evening's dish (the four day slots are the prototype's week; picking Ons/Lør/Søn says so).
- **Egne retter** — the form validates the name, takes a dynamic ingredient list with Lidl/REMA prices (the recipe's price is the ingredient sum), saves under `gaffel-egne-reter`, and shows up under "Dine egne retter" with an "Egen" badge plus Rediger / Slet.
- **Inspiration** — "Vis noget andet" swaps a single recipe into the hero spotlight in its accent colour; "Tilføj til ugen" opens the day picker and toasts `Torsdag er nu "Børneburger" · 44,00 kr`; season and mood chips filter the bands; "Vis flere" raises the cards per band.
- **Balance meter** — under the week card and in Ugestart step 04; it reads the current plan and repaints on every pick, swap, generator run and reset.
- **Foreslå / Overrask mig / Ud fra avisen** — build a plan through `buildPlan()` and apply it to the four slots, then toast `Ny uge · N tilbudsmatcher · X kr`. "Overrask mig" reshuffles within the rules.
- **Copilot** — five suggestions (four keyword answers plus "Find en ret i banken") and free text; the bank search uses the same recipes and can put a dish on a day without leaving the conversation.

## State

One record per week, stored under `gaffel-uge-<nr>-v1`, plus `gaffel-aktiv-uge` for the week you are looking at, `gaffel-setup-v1` for the household setup and `gaffel-egne-reter` for your own recipes. A week record holds `week`, `weekStatus` (`new` / `draft` / `locked`), `days`, `stores`, `offers`, `store`, `pick`, `lock`, `kept`, `recipe`, `checked`, `extra` and `news`. `recipe` is the day → recipe-id override map; empty means the day shows its own slot. A fresh week starts empty — `lock: {}`, no dishes picked — and week 45 keeps the demo week from the first brief (draft status, two dishes locked by Nanna, the mid-week flyer pending). Storage is `localStorage`, falling back to memory when storage is blocked. "Nulstil demo-data" in the footer drops every week, the setup and the active-week pointer; your own recipes are left alone because they are yours.

## Where this departs from the brief

- Five screens instead of three: Copilot has its own screen, and Ugestart is a separate flow rather than a panel on the overview.
- Dishes are full-width editorial rows instead of a 2×2 card grid; the per-dish accent sits in the drop cap, a short rule and the drawing instead of a thick left border.
- Instrument Serif is also used for the wordmark and section headlines, not only dish names and the hero headline.
- The warm chalk ground and terracotta field come from the references; they are not a neutral default.
- Ugestart shows seven evening chips (the brief says "4 chips" but lists seven days), with the first four selected and a 3–7 range.
- Step 03's summary reads "2 butikker læst · 1 venter · 70 tilbud · 11 varer matcher din husstand" — the brief's "3 butikker" counts Netto, whose flyer is not live.
- The nav gained two links (Opskrifter, Inspiration), so seven links no longer fit beside the week switcher at 1320px. The single-row nav breakpoint moved from 1320 to 1560px; below that the existing menu panel is used unchanged. Nothing else in the nav, its type or its spacing changed.
- The prototype week has four evening slots (man/tir/tor/fre), so the day picker offers exactly those four chips and says in one muted mono line that ons, lør and søn are not cooking evenings; there is no seven-day chip anywhere.
- Own recipes take their price from the sum of their ingredient prices, because the form has no single "price" field in the brief; Lidl/REMA/Kombi are summed from the ingredient rows.

## Demo content and limits

- From the brief: household, postcode, stores, the four dishes, 198,35 / 234,80 / 36,45 kr, receipt 247,00 → 176,45 (71%) / 70,55 (29%), "9 af 14 varer · 176,45 kr".
- Invented for the prototype: per-dish prices, the swap alternatives, item prices, the Kombi total (189,90 kr), receipt lines, the Copilot answers, the mid-week REMA drops that make up the banner's 22,10 kr, and the 48-recipe bank with its prices, offer matches and character lines. They are arithmetically consistent with the brief's totals, and the demo week still sums to 198,35 / 234,80 / 189,90.
- An uploaded receipt is previewed but not read; the lines are always the example lines.
- Ugestart's suggestions always cover man/tir/tor/fre; a different evening selection is saved but the four suggestions follow the prototype's dishes, and the screen says so.
- No photographs are used, so there is no image credits file.
- Checked while building: the 48 recipes and their category spread, the demo totals at 198,35 / 234,80 / 189,90 after recipe overrides and back, search for "burg" (4 results) and a miss, the generator in all three modes, the balance meter's sage, muted and ochre states, saving/editing/deleting an own recipe in `gaffel-egne-reter`, and the day picker on the bank, Inspiration and Copilot. Layout was checked at desktop width only; phone widths were written but not eyeballed.

## Revision: day picker, locked days, balance, shopping, week switch, a11y

- **A** `askDay()` in `assets/gaffel.js` builds its chips from `DISHES`, so the dialog shows Man/Tir/Tor/Fre only, with the muted mono line "Ons, lør og søn er ikke madlavningsaftener."; the old "Prototypen har retter til …" toast is gone from both pages.
- **B** New `G.setDayRecipe(d, id)` is the one place a recipe is placed on a day; a locked day returns `{ ok: false, lockedBy }`, `inspiration.html` and `opskrifter.html` answer with "Mandag er låst af Nanna — lås op på ugeoversigten først." plus a "Lås op" link to `index.html`, and locked days carry a lock icon and `aria-disabled` in the picker.
- **C** `balanceOf()` now separates `breaks` from `notes`: a missing vegetarian dish is a muted "Ingen vegetarret endnu · Se vegetarretter" note, real breaks (two soups, three of one protein, three oven dishes in a row) keep the ochre tone, and `opskrifter.html` reads `?protein=ingen` to preselect the "Vegetar" chip and filter the bank.
- **D** `shopping.html` renders offer tags with the shared `chip` component (`Avistilbud` ochre, `Prisbog` blue) and mono `label` metadata, so the list reads as the same product as `inspiration.html`; departments, "Har hjemme", *Diverse (uden for madplan)*, the receipt arithmetic and 176,45 / 70,55 / 247,00 are untouched.
- **E** The week switcher repaints header sum, hero, the four dishes, the balance line, the lock button and the CTA from one `paint()` pass: a not-started week shows `—` everywhere with "Start ugen" → `ugestart.html`, and 45 → 46 → 45 three times returns 198,35 / 234,80 / 189,90 with no stale numbers.
- **F** The day dialog and the swap panel move focus inside on open, close on Esc and return focus to the opener; `prefers-reduced-motion: reduce` disables mask reveals, Lenis and count-up on all pages; at 390px the day chips, swap panel and category chips wrap instead of scrolling (`scrollWidth === clientWidth` with the panels open).

## Revision: ventetilstand

- **A** `G.loader(opts)` in `assets/gaffel.js` og `.od-load` i `assets/gaffel.css`: én blok i `document.body` med mono-label øverst til venstre, scene midt, serif-linje der skifter pr. trin, trin-liste med `01`–`04`, 1 px `--ochre`-linje der fyldes over den samlede tid og diskret "≈ N sek". `role="status"`, `aria-live="polite"` på trin-linjen, `aria-busy="true"` mens den kører, og fokus flyttes til `<h2 tabindex="-1">` ved start.
- **B** Scenen er fire håndkodede SVG-former (gulerod, løg, gryde, tallerken), 2,25 px stroke i `currentColor`, 64×64. De glider ind fra x:80 med 520 ms `cubic-bezier(.22,1,.36,1)` og 8 px settle, forskudt 60/130/200/270 ms, og stabler opad. Når stakken står, tipper den 8° mod højre og hældes ned i en trapez-kurv, der tegnes med `stroke-dasharray`, hvorefter næste loop begynder — maks. fire loops. Kun `transform`/`opacity`, `will-change: transform`; ingen partikler, gnister eller spinner.
- **C** Ét trin pr. 700 ms; ✓ kommer først når tiden er gået. Efter 6 s vises "Det tager lidt længere tid end normalt." plus knappen **Fortsæt alligevel** (fokusérbar, synligt fokus), der straks kalder `done()`. Et 10 s-værn kalder `done()` automatisk, hvis loaderen stadig står — aldrig en fastlåst tom side. `Esc` afbryder intet.
- **D** `setup.html`: `finish` skriver ikke længere "Sætter ugen op…", men kalder `G.loader` med de fire trin; validering, filtre, `G.saveSetup`, `#done`, fokus på `#doneTitle` og toasten ligger uændret i `L.done()`. Rækkefølgen er loader → fire trin → done-skærm.
- **E** `ugestart.html`: den 900 ms døde pause er erstattet af samme loader i kort form — "Låser ugen", "Regner kurven", 450 ms hver (150 ms ved reduced motion), derefter redirect til `shopping.html` som før.
- **F** `prefers-reduced-motion: reduce`: scenen står færdigbygget (stak og kurv tegnet), kun trin-listen og progresslinjen bevæger sig. Ved 390 px skaleres scenen til max 240 px bred, og loaderen giver ingen horisontal scroll (`scrollWidth === clientWidth`); teksten på `--chalk` bruger `--ink`/`--ink-2` som resten af siderne.
- **G** Totaler (198,35 / 234,80 / 189,90 og 176,45 / 70,55 / 247,00), de fire madlavningsaftener, låse-logikken, de 48 retter, palette, fonte og nav er urørt; ingen nye sektioner på `index.html`, `inspiration.html` eller `opskrifter.html`.

Testet i browser (390 px og desktop, reduced motion slået til og fra): de fire trin tikker ved 0/700/1400/2100 ms med ✓ og skiftende serif-linje, loaderen fjernes når trinnene er færdige, "Det tager lidt længere tid end normalt." + "Fortsæt alligevel" dukker op efter 6 s og afslutter straks, 10 s-værnet og `Esc` opfører sig som aftalt, scenen står stille under reduced motion, og `setup.html`/`ugestart.html` kører loader → done/redirect med fokus på `#doneTitle` og uændret toast.

## Revision: ventetilstand — rettelser

- **A** `@keyframes odShapeIn` holder formerne på `opacity: 1` indtil 94 %, glider ned i kurven med `translate3d(46px, 26px)` og er 0 ved 99 %; `0 %` af næste loop starter igen på `opacity: 0` og `translate3d(80px, 0)`. Det tomme vindue er dermed ~1 % af loopet (≈19 ms), ikke 420 ms. Forskydningen er 60/130/200/270 ms.
- **B** Den egentlige årsag til den døde skærm var `@keyframes odTilt`: stakken gik til `opacity: 0` ved 72 % og blev der, så alle fire former var væk i 28 % af hvert loop uanset deres egen kurve. `odTilt` animerer nu kun rotationen (0° → 5° → 8°, `opacity: 1` hele loopet), og `odBasket` tegnes færdig ved 20 % og bliver stående — kurven er det eneste, der står tilbage i hullet.
- **C** Formerne er tegnet om i `viewBox="0 0 64 64"`, renderet 64×64, `stroke-width: 2.25` på yderformerne: gulerod som spids trekant med fire grønne toppe i `--sage` og to ribber, løg som pære med hals, to indre buer i `--ink-2` og grøn stilk, gryde med bredere krop, låg-linje, knop og håndtag på hver side plus `fill: var(--paper)` så den dækker stakken, tallerken med yderste cirkel i `--ink`, inderste i `--ink-2` og et lille `--chalk`-fyld i midten. Ingen emoji, ingen andre fyldfarver.
- **D** `--od-bottom` er 62 px og `--od-stage` 300 px høj; 480 px-medieforespørgslen skalerer ikke længere formerne ned til 50 px, så de også er 64 px ved 390 px.
- **E** Ventende trin er `opacity: .78` med `--ink-2` (færdige trin beholder `opacity: 1`).
- **F** `.od-load__basket` står `left: 56%` og `width: 96px`, `.od-load__stage` har `overflow: visible`; kurven har nu 10 px luft til stage-kanten. Serif-linjen skifter ud på 90 ms, ind på 180 ms, og teksten udskiftes efter 90 ms i stedet for 140 ms.

Målt i Chrome, 390 × 844, `deviceScaleFactor: 2`:

1. **Tomt vindue:** 191 prøver à 20 ms gennem 3,8 s (to hele loops) — mindst to former med `opacity ≥ 0,3` i hver eneste prøve; nul prøver under to. Fem skærmbilleder med 120 ms mellemrum hen over hæld og genstart (1760/1880/2000/2120/2240 ms) viser 4/3/3/3/4 synlige former.
2. **390 px:** alle fire former er 64 px og læses som gulerod, løg, gryde og tallerken i stakken.
3. **Kontrast:** ventende trin mod `--chalk` måler 3,85:1 (før 2,41:1 ved `.55`). Det er over 3:1 til store tekster, men under 4,5:1 for 14 px brødtekst — bevidst valg efter `.78`-specifikationen.
4. **Kurv:** stage 75–315 px, kurv 209–305 px ved 390 px bredde — 10 px inde, intet klip; `scrollWidth === clientWidth === 390`.
5. **Reduced motion:** stak, former og kurv står med `opacity: 1` og `transform: none`, alle fire former inde i den 240 × 300 px stage — ingen frossen usynlig frame.
6. **Flow:** trinnene tikker ved 700/1400/2100/2800 ms, "Det tager lidt længere tid end normalt." + **Fortsæt alligevel** vises efter 6 s og fjerner loaderen straks ved klik, 10 s-værnet fjerner den af sig selv, og `document.body.style.overflow` gendannes.

## Revision: ventetilstand — ikoner

- **A** Løget er erstattet af en tomat: `<circle cx="32" cy="36" r="17">` i `viewBox="0 0 64 64"`, `stroke="currentColor"`, `stroke-width="2.25"`, ingen fyld. Blomsten ovenpå er `--sage` med `stroke-width: 2` (`M32 19c0-4 2-6.5 5-7` plus de fem blade), og refleksen er én bue i `--ink-2`. Nøglen i `SHAPE_SVG` hedder nu `tomato`, og stakken er `carrot → tomato → pot → plate`.
- **B** Kurven har fået hanke og flet: krop `M10 22h84L84 56H20z`, to buer `M22 22c2-8 8-12 14-12` / `M82 22c-2-8-8-12-14-12`, tre diagonale flet-linjer i `--ink-2` (`stroke-width: 1.5`, `opacity: .7`) og en `stroke-width: 2.5`-kant `M10 22h84`. `viewBox="0 0 104 62"` og farven fra `.od-load__basket { color: var(--sage) }` er uændret.
- **C** Stakken er trappet: `--od-bottom` er `i * 60px` (før 62 px), `--od-shape-x` er `i * -4px`, og `.od-load__shape` har nu `left: calc(38% + var(--od-shape-x, 0px))`, så hver form står 4 px til venstre for den under.
- **D** Alt andet i loaderen er urørt: `odShapeIn`/`odTilt`/`odBasket`, 60/130/200/270 ms-forskydningen, trinene, 6 s-teksten, "Fortsæt alligevel", 10 s-værnet, `Esc`, `role="status"`, `aria-busy`, fokus på `<h2 tabindex="-1">` og reduced-motion-reglerne.

Målt i Chrome efter ændringen:

1. **1440 × 900:** scenen er 240 × 300 px centreret, alle fire former 64 × 64 px med `opacity: 1`, x-forskydning 59/55/51/47 px, bund 0/60/120/180 px, kurv 134–230 px. `scrollWidth === clientWidth === 1440`. Skærmbillede: `assets/qa/ventetilstand-1440x900.png`.
2. **390 × 844:** formerne 64 × 64 px, x 134/130/126/122, bund 0/60/120/180, scenen 75–315 px og kurven 209–305 px — intet klip, `scrollWidth === clientWidth === 390`. Tomat og kurv kan skelnes uden forklaring. Skærmbillede: `assets/qa/ventetilstand-390x844.png`.
3. **Reduced motion:** de fire former og kurven måler `opacity: 1` og `transform: none`, kurvens `stroke-dashoffset` er `0px` — hele scenen står færdigbygget statisk.
4. **Tomme frames:** animationerne blev sat på pause og `currentTime` trådet 0 → 3800 ms i 20 ms-skridt (191 prøver, to hele loops). Mindst to former havde `opacity ≥ 0,3` i hver eneste prøve; nul prøver med nul synlige former, nul prøver under to. Alle fire former falder først under `opacity 0,9` ved **94,2 %** af loopet, altså synlige til 94 % som aftalt.

## Ventetilstand

> Enhver handling, der varer over 400 ms, skal vise aktivitet: fuldskærms `G.loader` ved navigation eller blokering, inline indikator ved chat og scanning.

Reglen gælder hele prototypen. Fuldskærms-loaderen bruges ved opsætning, ugestart, "Lås ugen" og når en ret gemmes fra banken; chatten og bon-scanningen holder aktiviteten inde på siden med henholdsvis tre prikker i boblen (`.dots`) og `is-scanning`-animationen.

## Revision: loaderen er mærket

Mad-stakken, kurven, de fire SVG-former og alle `odShapeIn`/`odTilt`/`odBasket`-keyframes er fjernet. Loaderen er nu `gaffel.`-mærket, der arbejder.

- **A** `loader()` i `assets/gaffel.js` har samme API — `G.loader({label, steps, ms, lines}).done(cb)` — og samme sikkerhed: 6 s-teksten med **Fortsæt alligevel**, 10 s-værnet, `role="status"`, `aria-busy="true"` og fokus på `<h2 tabindex="-1">`. Mærket er syv `<span>`-tegn (`g a f f e l` + `.`) i en `aria-hidden="true"`-container i Instrument Serif, `clamp(52px, 11vw, 104px)`, `letter-spacing: -.045em`, `line-height: 1`. Punktummet er `--terra`, resten `--ink`.
- **B** Hvert tegn har tre animationer: `odLoadIn` (640 ms, `translateY(.16em)` → `0`, `opacity .18` → `1`, 45 ms forskydning — de første ~700 ms "tænder" ordet), `odLoadSettle` (420 ms, `1` → `.18`) og `odLoadWave` (`1260 ms` uendeligt, 70 ms forskydning pr. tegn: 420 ms op, 420 ms ned, 420 ms hvil). `odLoadSettle` findes, fordi bølgen ellers skulle springe fra `1` til `.18` ved sit første keyframe; nu mødes de to på `.18` uden blink. Ingen hop, ingen `scale` på bogstaverne — kun `opacity`. Punktummet pulserer `scale 1 → 1.18 → 1` over 1,4 s, `ease-in-out`, `transform-origin: 50% 82%`.
- **C** Under mærket står én serif-linje, `clamp(22px, 3vw, 30px)`, i `aria-live="polite"`, der skifter pr. trin; under den den 1 px `--ochre`-linje, der fyldes over den samlede tid. Trin-listen med `01`–`04`, tælleren og "≈ N sek" er væk, og `--od-loops`/`--od-hint` er droppet. `label`-linjen øverst til venstre og "Fortsæt alligevel"-blokken er urørt. Progresslinjen sættes nu også af et 80 ms-timeout, så den ikke står stille, når animation frames er spærret i en baggrundsfane.
- **D** `prefers-reduced-motion: reduce`: `animation: none`, bogstaverne står på `opacity: 1`, `transform: none`, punktummet står stille; trin-linjen skifter og progresslinjen fyldes stadig.

### Setup lander i Ugestart

- **A** `L.done()` i `setup.html` gemmer opsætningen præcis som før (`G.saveSetup`), sætter `sessionStorage['gaffel:setup-just-saved'] = '1'` og går direkte til `ugestart.html`. Kortet "Ugen er din." er ikke længere mellemstation.
- **B** `ugestart.html` viser toasten "Opsætningen er gemt" én gang og fjerner flaget. Toasten hører til der, hvor opsætningen tages i brug.
- **C** `#done`-markup'et er bevaret og vises kun på `setup.html?done=1`; felterne fyldes af `fillDone()`, som nu deles af ?done=1-visningen. Uden parameteren kan kortet ikke nås efter loaderen.
- **D** Bunden af Ugestart har en diskret "Ret opsætning"-lenke til `setup.html?done=1`.

### Ventetilstande gennemgået

- `opskrifter.html`: et klik på "Vælg til en dag" viste før 700 ms død tid før redirect til `index.html`. Nu vises den kompakte loader (`ms: 350`, ét trin "Gemmer retten") og redirect sker i `L.done()`.
- `copilot.html`: svaret har allerede en inline pending-boble med tre prikker (`.dots`, `role="status"`, `aria-label="Copilot tænker"`), der indsættes straks efter brugerens besked og fjernes, når svaret skrives. Ingen fuldskærms-loader i chatten — den er uændret.
- `ugestart.html`s avis-gennemlæsning med flueben, `shopping.html`s `is-scanning` og den kompakte loader ved "Lås ugen" er urørte.

### Accept — målt i Chrome

1. **Setup → Ugestart:** `localStorage` tømt, tre trin gennemført, "Gør ugen klar" trykket. Loaderen står i 2,8 s (4 × 700 ms) med `gaffel.` og lander på `/ugestart.html`, hvor toasten "Opsætningen er gemt" vises og flaget er `null` bagefter; `#done` er `hidden`.
2. **Bølgen:** tre skærmbilleder med 200 ms mellemrum viser forskellig opacity pr. bogstav — målt `[0.20, 0.32, 0.52, 0.75, 0.92, 0.99, 0.97]` i én prøve — og punktummet skifter størrelse (`matrix(1.149, …)` mod `matrix(1.076, …)`). Ingen `.od-load__stage`, `.od-load__shape`, `.od-load__basket` eller `.od-load__steps` i DOM'en; `.od-load__mark` har syv tegn og `aria-hidden="true"`. Skærmbilleder: `assets/qa/loaderen-390x844-1…6.png`.
3. **Reduced motion:** alle syv tegn måler `opacity: 1`, `transform: none`, nul animationer; trin-linjen skiftede fra "Læser aviser" til "Finder tilbud" efter 600 ms.
4. **390 px:** mærket måler 96 × 52 px, alle tegn 52 px høje, intet klip i top eller bund, `scrollWidth === clientWidth === 390`.
5. **Faldgruber:** "Det tager lidt længere tid end normalt." + **Fortsæt alligevel** kommer frem (målt ved 6,8 s pages tid i en baggrundsfane, hvor timere er clamped), klik fjerner loaderen og gendanner `document.body.style.overflow`; 10 s-værnet fjerner loaderen uden `done()`; `setup.html?done=1` viser opsætningskortet med husstand, butikker, AI-motor, fokus på `#doneTitle` og "Ret opsætning".
6. **Ingen regression:** 198,35 / 234,80 / 189,90 kr på overblikket, 176,45 / 70,55 / 247,00 kr på bonnen, 48 retter i banken og de fire madlavningsaftener man/tir/tor/fre.
