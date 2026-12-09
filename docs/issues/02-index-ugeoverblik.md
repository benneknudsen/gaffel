---
title: "feat(ui): portér ugeoverblikket med fire pladsrætter, priser og illustrationer til /"
labels: ["type: feature", "area: ui", "wave: 1"]
branch: feat/index-ugeoverblik
depends_on: [1]
gate: "npx tsc --noEmit && npm run build"
---

## Kontekst

Første skærm i kodewelle 1. Kilde: `design/reference/index.html` (496 linjer) med `assets/gaffel.js` og `assets/gaffel.css`. Kontrakt: HANDOFF §1 (rute `/`, tilstandsbetinget h1), §3 (invarianter med tal), §4 (48 opskrifter, fire pladser i `DISHES`, query-parametre). Beslutninger: §1.16 (ugebræt-alignering), §1.17 (illustrationen følger retten), §1.13 (rettens navn er trykfladen, "Se ret"), §1.11 (målte værdier for copy og overløb), §1.2/1.6 (interaktivt valg bygges på ui-sdk-primitives), §2.5 (NumberFlow til levende priser), §1.15 punkt 3 (3D kodes i v2 — kun den statiske SVG bruges her).

## Omfang

- `app/page.tsx` (server component) + klient-øer, portering af `index.html` sektion for sektion:
  - Hero med tilstandsbetinget overskrift `new`/`started` (`index.html` linje 30–47), ugekort-aside med rækker og låst-bar (linje 51–69), vignette og wordmark.
  - Nøgletal + donut (linje 74–108) og butiksduel med segmentknapper Lidl/REMA/Kombi (linje 110–123).
  - De fire rætter: `row()`-strukturen (linje 356–397) med børnenote, mononote, pris pr. butik og handlingerne "Se ret"/"Lås (op) ret"/"Skift ret"; skift-flowet med alternativliste, "Skriv din egen ret" og "Behold" (linje 358–372, `G.openRecipeForm` i `gaffel.js` linje 791).
  - Illustrationerne: `MOTIFS` (elleve motiver) og `ART_RULES` (ti prioriterede regler, `rulle` før `kød`, `fiskefrikadel` før `kød`) med fallback `tallerken` (`index.html` linje 214–350) som SVG-komponent; opslag på rettens navn, ikke plads (`artFor(G.dayName(d))`, beslutninger §1.17).
  - Tom-uge-tilstanden: fire stiplede pladser og tom-række-detaljen i ugekortet, `dishes__empty` med CTA og den statiske tallerken-SVG (`index.html` linje 401–419; `gaffel-plate.js` `staticSvgMarkup` linje 84). Ingen 3D-mount i welle 1.
  - Plan-knapperne "Foreslå ugens retter"/"Overrask mig"/"Ud fra avisen" (`index.html` linje 474–488, `buildPlan`/`applyPlan`/`planStats` i `gaffel.js` linje 454–508), "Kør med sidste uges butikker" (`quickStart`, `gaffel.js` linje 650), mørk marquee (linje 155–164) og copilot-teaseren som statisk markup med links (linje 142–152).
- Data porteres som typede moduler fra `gaffel.js`: `DISHES` (linje 41–64), `STORES` (20), `WEEK_NOS` (37), opskriftsbankens felter for navn/kategori/protein/minutter/kid/pris pr. butik, samt uge-state (week, weekStatus, days, stores, store, lock, recipe, checked) med klient-side persistens som prototypens (`gaffel.js` linje 161–233) — det egentlige datalag er ikke welle 1 (HANDOFF §4: klient-tilstand bæres af query-parametre og klient-state).
- Butiksduelens segmentgruppe og skift/egen-dialog følger ui-sdk-reglen (beslutninger §1.2 regel 1, §1.6): valg via selection-primitive i én wrapper i `components/ui/`, sider importerer aldrig `@ui-sdk/*` direkte (§1.2 regel 5).
- Pris-tal der ændrer sig ved butiksskift animeres med NumberFlow (beslutninger §2.5, `@number-flow/react`), ikke ved ren re-render af teksten.

## Uden for omfang

- 3D-tallerkenen (`GaffelPlate.mount`) — statisk SVG er welle 1, 3D er v2 (§1.15 punkt 3).
- Copilotens funktion (teaseren renderes med prototypens markup; spørgsmålene linker til `/copilot`, som ikke har indhold i denne welle).
- Navnets links skal følge query-parametren: `opskrift.html?dag=<key>` → `/opskrift/[id]?dag=<key>` — selve opskriftssiden er issue 03; dette issue leverer kun linkene.

## Accept

- [ ] `/` svarer 200; h1 er tilstandsbetinget præcis som prototypen: ny uge → *"Uge 46 venter på sine aviser. Fire aftener, én kurv, 198,35 kr."*-formen, startet uge → *"Fire aftener, én kurv, …"*-formen (`index.html` linje 31–39).
- [ ] Ved 1280 px: ret-titler på x=221 på alle fire rætter, illustration 168×168 px, og handlingerne har samme geometri på hver række — styret af grid (beslutninger §1.16).
- [ ] Rettens navn er linket til opskriftssiden med 44–54 px klikhøjde og synlig fokusring; "Åbn opskrift"-linket peger samme sted (beslutninger §1.13); "Se ret" er primær handling på alle fire kort, også når dagen er låst (§1.14).
- [ ] Illustrationen følger retten: skift en ret og motivet skifter i samme rendering; opslag via navn, aldrig pladsnummer; ingen ansigter i stregerne; motiver i `viewBox="0 0 120 120"`, stroke-width 1.6 (beslutninger §1.17, HANDOFF §3).
- [ ] Trykflader mindst 44 px (HANDOFF §3).
- [ ] Ingen `aria-pressed="true"` på to knapper i butiksduellen samtidig (beslutninger §1.6 om single-selection).
- [ ] 0 px vandret overløb ved 320, 390 og 1280 px målt mod `assets/qa/baseline` (HANDOFF §9). NB: §1.11 (nov.) noterede 10 px overløb på `index.html` ved 320, §1.16 (dec.) målte 0 px — hvis baselinens skærmbillede viser overløb, skal match gæelde baselinen; opfind ikke en rettelse.
- [ ] Reduced motion: ingen løbende animationer; indholdet er stadig fuldt funktionelt.
- [ ] Ingen hex-farve uden for `design/tokens.css`.

## Bevis

- Gate grøn i arbejdstræet.
- `grep` efter hex/rgb uden for `design/tokens.css` — 0 træffer.
- Manuel a11y-tjekliste pr. wrapper (beslutninger §1.9, alle 8 punkter) — kørt og noteret i PR-beskrivelsen.
- Browsermålinger ved 320/390/1280: x=221-tjek, illustration 168×168, overløbsmåling `document.documentElement.scrollWidth - clientWidth` = 0.
