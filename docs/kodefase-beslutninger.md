# Gaffel — tekniske beslutninger for kodefasen

Status: beslutningsgrundlag, skrevet før kodestart. Verificeret **2026-11-24** (versionsnumre fra npm, dokumentation fra udgiverne).
Designkilden er fortsat OpenDesign-projektet `8cc24855-1ec8-45b3-8f21-f516b28fa604` — dette dokument ændrer ikke designet, kun hvordan det bygges.

---

## 0. Faste rammer (arvet fra design-fasen)

| Rammesætning | Beslutning |
|---|---|
| Stack | Next.js 16.4.6, React 19.3.1, TypeScript strict |
| Framework-funktioner | Next 16.4 giver **Turbopack som standard** (2–5× hurtigere builds), **Cache Components med `use cache`** og `proxy.ts` i stedet for `middleware.ts`. Vi bruger `use cache` på opskriftsbank og statiske data — **aldrig** på priser eller tilbud uden tidsstempel (en forkert pris i butikken er værre end ingen). |
| Farver | `design/tokens.css` er **eneste** farvekilde. Ingen hex-koder i komponenter. |
| Visuel sandhed | `assets/gaffel.css` fra prototypen er referencen; én screenshot-baseline pr. skærm før den regnes som færdig |
| Test | Intet nyt test-framework i første iteration. Gate = `next build` + `tsc --noEmit` + manuel a11y-tjekliste (afsnit 1.9) |
| AI | Vercel AI SDK er **kerne fra start**, ikke et senere tilvalg (afsnit 2.1). Copilot er en hovedfunktion, ikke en detalje. |
| CSS | Håndskrevet CSS med design-tokens + CSS Modules. **Ingen Tailwind** (afsnit 0.1). |
| Sprog i UI | Dansk. Kodekommentarer og commits på engelsk. |

### 0.1 CSS-arkitektur — beslutning: uden Tailwind

Målt på prototypen (`assets/gaffel.css`, 2026-11-24):

| Tal | Værdi |
|---|---|
| Linjer / regelblokke | 703 / 473 |
| Navngivning | BEM hele vejen: `.nav__pill`, `.btn--ink`, `.od-load__ch` |
| Egne CSS-variabler | 57 |
| Media queries | 45 |
| Keyframes | 17 |

Det er afgørende for valget: 473 formålsbestemte regler med BEM og 17 keyframe-koreografier **kan ikke porteres** til utilities — de skal skrives om, og hver omskrivning er en lejlighed til at ramme ved siden af designet. De 45 breakpoints er redaktionelle (fx loaderens `clamp(52px, 11vw, 104px)` og navets 1560 px-kollaps), ikke de fire skærmstørrelser et utility-system arbejder i.

**Beslutning:**

- `app/globals.css` porterer prototypens CSS uændret, med `@layer tokens, base, components;` forrest og tokens i egen fil.
- Nye komponenter får **CSS Modules** (`recipe-search.module.css`), så nye navne ikke kan kollidere med de globale BEM-klasser. Ported CSS bliver global, fordi den allerede er namespaced.
- Styling af ui-sdk-dele sker på `[data-slot]` + `data-state` (afsnit 1.4), ikke via utilities.
- Moderne CSS frem for et framework: `clamp()` til typografi, `@layer` til rækkefølge, `color-mix()` til tilstande, container queries i komponenter hvor bredden afgør layoutet — ikke viewporten.

**CV-begrundelse for at vælge det fra:** Tailwind er allerede dækket af portfolio-repoet (`benjaminschou.dk`, Next 16 + TS + Tailwind). Gaffel bliver den anden, sjældnere historie: *design-tokens som eneste farvekilde, BEM + CSS Modules, moderne CSS og et designsystem porteret 1:1 fra et designtool*. To forskellige historier er mere værd end den samme to gange.

**Hvis du alligevel vil have Tailwind** (og det er et legitimt ønske): så kun som layout-lag i ny, ikke-designet krom — `/dev/ui`, indstillingssider, fejltilstande — aldrig på de skærme OpenDesign har leveret. Rækkefølgen skal da være præcis som i 1.4, fordi Tailwinds preflight ellers nulstiller ui-sdk's basals.

---

## 1. UI-laget: UI SDK — all-in

### 1.1 Hvad det er, mekanisk

`@ui-sdk/core` er en framework-fri TypeScript-model for **adfærd**. En komponent beskrives som en *primitive*:

```ts
definePrimitive({
  name: "…",
  state: () => ({ … }),          // komponentens data
  api: (context) => ({ … }),     // funktioner der ændrer data
  slots: (slot) => ({ … }),      // DOM-delene, med attrs(state) og hændelser
})
```

`attrs` mapper state → HTML-attributter (herunder ARIA). `slots` beskriver delene; en adapter gør dem til rigtige elementer (`createParts(primitive, { root: "button" })` i React). Delene er **ustylede** og eksponerer `[data-slot="…"]`, `data-state` og CSS-variabler.

Ovenpå ligger de færdige *behaviors*, som er de usynlige dele man normalt skriver forkert:

| Behavior | Løser |
|---|---|
| `createPopup` | Placering, dismiss ved Escape/klik udenfor, fokus tilbage til trigger |
| `createListbox` | `aria-activedescendant`, piletaster, Home/End |
| `createTypeahead` | Fuzzy-match med rangering + skærmlæser-announcement ("3 retter matcher") |
| `createRovingFocus` | Ét Tab-stop for en hel liste/grid |
| `createSelection` | En/flere valg, Shift/Ctrl som filbrowser |
| `createReorder` | Omarrangering med pointer **og** tastatur |
| `createViewport` | Pan/zoom (fx beskæring af kvitteringsfoto) |
| `createVirtualizer` | Render kun synlige rækker |
| `createResize` | Træk i håndtag |

Shippede komponenter ovenpå samme behaviors: `Select`, `Combobox`, `Field`, `Tabs`, `Date Picker`, `Menu`.

**Agent-broen** er en separat funktion: komponenterne kan melde navne, værdier og handlinger til en agent, som så opererer UI'et uden screenshots (`act { steps }`), med `data-agent-confirm` som samtykke-markering og filtrering af skjult indhold. Relevant i fase 2, ikke fase 1 (se 1.7).

### 1.2 Hvad "all-in" betyder — fem regler

1. **Alt interaktivt med fokus, popup, valg eller omarrangering bygges på primitives.** Knapper og links forbliver native elementer.
2. **Ingen parallel UI-libs.** Radix, base-ui, shadcn/ui, Headless UI og Reach tilføjes ikke — ui-sdk er laget, ikke et supplement til et andet lag. Tilføjer vi begge, får vi to konkurrerende fokus- og portal-modeller.
3. **Én wrapper pr. komponent**, i `components/ui/<navn>.tsx`, med en header-kommentar der nævner hvilke behaviors den bruger.
4. **Eksakt version, ingen caret.** `--save-exact`. Beta'en udgiver flere gange om ugen; `^0.1.0-beta.x` er en tidsindstillet bombe.
5. **Sider importerer aldrig `@ui-sdk/*` direkte** — kun via `components/ui/*`. Det er den regel der gør en exit til ni filer i stedet for en refaktor.

### 1.3 Install (verificeret 2026-11-24)

```bash
npm i --save-exact @ui-sdk/react@0.1.0-beta.17 @ui-sdk/core@0.1.0-beta.17
npx skills@latest add vercel-labs/ui --skill ui-sdk
```

`@ui-sdk/react` kræver `react >= 19` og `@types/react >= 19.2.10` — begge opfyldt af React 19.3.1.

Tilføj til `AGENTS.md` (så coding-agenten læser API'et i stedet for at gætte):

```md
Before using ui-sdk, follow the ui-sdk skill if it's installed, and read
node_modules/@ui-sdk/react/docs/llms.txt. To build a new component, also search
node_modules/@ui-sdk/react/docs/core.md by heading, and read rendering.md next to it.
```

### 1.4 CSS-lag

Uden Tailwind — `app/globals.css` starter med lag-rækkefølgen, så ui-sdk's base aldrig slår vores tokens:

```css
@layer ui-sdk, tokens, components;

@import "@ui-sdk/core/web.css";
@import "./tokens.css";
```

Med Tailwind (hvis det bliver aktuelt) er rækkefølgen den udgiverne kræver — Tailwinds preflight må ikke nulstille ui-sdk's basals:

```css
@layer ui-sdk;
@import "tailwindcss";
@import "@ui-sdk/core/web.css" layer(components);
```

Styling sker på `[data-slot]` + `data-state` og refererer **kun** tokens:

```css
[data-slot="combobox-trigger"] { border-bottom: 1px solid var(--line); }
[data-slot="combobox-trigger"][data-state="open"] { border-color: var(--terra); }
```

### 1.5 Klientgrænse

Primitives er stateful og kan ikke rendere i en server component. Konvention:

- Sider og layouts forbliver server components.
- Hver wrapper er `"use client"` og udgør en ø af interaktivitet.
- Data hentes i server components og sendes ind som props; wrappers laver ingen dataadgang selv.

### 1.6 Komponent-inventar: skærm → behaviors

| Gaffel-komponent | Bygges som | Behaviors | Fil |
|---|---|---|---|
| Opskriftsøgning ("burg" → burger) | `Combobox` (shipped) | popup + listbox + typeahead + selection | `components/ui/recipe-search.tsx` |
| Filterchips (Alle/Vegetar/…) | Toggle-primitiv, én valgt ad gangen | `createSelection` + `createRovingFocus` | `components/ui/chip-group.tsx` |
| Dag-vælger (`askDay`) | Dialog | `createPopup` (fokusfælde, Escape, retur til trigger) | `components/ui/day-picker.tsx` |
| Butiksskifter (Lidl/REMA/Netto) | `Select` eller `Menu` | popup + listbox/roving focus | `components/ui/store-picker.tsx` |
| Uge-skifter (‹ 45 ›) | To knapper + live tal | NumberFlow til tallet (se 2.5) | `components/week-switcher.tsx` |
| Nav-overløb på desktop | `Menu` | popup + roving focus | `components/ui/nav-overflow.tsx` |
| "Har hjemme"-lager | Multi-select-liste | `createSelection` | `components/ui/pantry-list.tsx` |
| Fire aftener / uge-bræt | Reorder-liste | `createReorder` | `components/ui/week-board.tsx` |
| Bon-upload + beskæring | Dropzone + viewport | `createViewport` | `components/ui/receipt-crop.tsx` |
| Toast | Sonner (2.0.8) | — (egen lib, ikke ui-sdk) | `components/ui/toast.tsx` |

Chips-rækken er ikke kosmetisk: i prototypen kunne `?protein=ingen` sætte **to** chips til `aria-pressed="true"` samtidig. `createSelection` i single-mode gør den tilstand umulig.

### 1.7 Agent-broen — fase 2, ikke fase 1

Slås først til når Copiloten faktisk bliver en agent (BYOK-model der skal *udføre* noget i UI'et). Indtil da er `data-agent-*` kun ekstra DOM-overflade og et sikkerhedsspørgsmål uden en modpart.

Når den slås til: `agent.tools` eksponeres bag `data-agent-confirm` på alt der skriver (lås uge, slet ret, køb), og `data-agent-hidden` på persondata. WebMCP er den browser-inbyggede variant af samme bro — samme beslutningspunkt.

### 1.8 Exit-plan (hvis beta'en brækker)

- **Berøringspunkt:** kun `components/ui/*`. Domænekode (`lib/`, `app/`) må ikke kende ui-sdk's typer.
- **Erstatninger:** base-ui (popup/listbox/selection), dnd-kit (`createReorder`), TanStack Virtual (`createVirtualizer`), `cmdk` (⌘K).
- **Trigger:** to brydende ændringer inden for en måned, eller en a11y-fejl vi ikke selv kan patche.
- **Kostnad ved exit:** ni små filer, ikke en refaktor. Det er hele grunden til regel 5 i 1.2.

### 1.9 Sådan ved vi at det virker (uden nyt framework)

Pr. wrapper, manuelt, før den regnes som færdig:

1. Tab igennem: komponenten fylder **ét** Tab-stop (ikke ét pr. element).
2. Piletaster flytter markering; Home/End virker.
3. Skriv 2–3 bogstaver: markeringen lander på bedste match, Enter vælger.
4. Escape lukker og **fokus er tilbage på triggeren**.
5. Klik udenfor lukker uden at fokus forsvinder.
6. Skærmlæser (VoiceOver) læser rolle, navn, tilstand — og antallet af match ved søgning.
7. `aria-pressed`/`aria-selected` kan ikke stå på to elementer samtidig i single-mode.
8. Reduced motion: ingen bevægelse, stadig funktionel.

Plus screenshot-baseline pr. skærm. Det er gate'en — ikke et testframework. I v1 kører Vitest (Node-miljø) som automatisk regressionstest ved siden af gate'en (#19).

### 1.10 Bevis i repoet

Det der gør arbejdet læsbart for en fremmed — og for en ansætter: `components/ui/*` med behaviors nævnt i header, `tokens.css` som eneste farvekilde, a11y-tjeklisten i 1.9 og screenshot-baseline pr. skærm. Det er den slags der kan læses uden at spørge om lov.

CV-formuleringer, interview-svar og hvad der ikke må overdrives ligger i jobstack-repoet (`~/code/ai-job-search/documents/projekter/gaffel-cv-materiale.md`) — ikke her, i et offentligt repo.

### 1.11 Fire designrettelser — kørt gennem OpenDesign

Prototypen i OpenDesign er den UI-kilde koden skal porteres 1:1 fra, og **enhver designændring går gennem `start_run`** — samme sporing som kode går gennem `oc-issue`. Rettelserne nedenfor blev kørt som run **`0848ab62-ebdc-4606-8134-2aed47ee399c`** (agent `hermes`, model `nous:anthropic/claude-sonnet-5.5`, skill `frontend-design`, `deliverableValid: true`, 5 opdaterede filer). OpenDesign gemte selv en ny version af hver ændret fil i projektets `.file-versions/`, så runnet kan spores og rulles tilbage dér.

Verifikation efter runnet — målt i browseren, ikke læst fra runnets egen rapport:

- Bonen: `Varer 259,00 kr − rabatter 12,00 kr (3 linjer) = 247,00 kr`, tre og kun tre linjer med rabatunderlinje, 52 px på almindelige linjer og 66 px på de rabatterede; segmentknapper og priskolonne har samme vertikale midte (delta 0 px). Skift af en linje mellem Madplan og Diverse flytter beløbet korrekt (146,50 + 100,50 = 247,00) og efterlader rabatterne urørte.
- Filtrene: `PROTEIN`-label (11 px, uppercase, letter-spacing .08em) på linje med chipsene, `role="group"` + `aria-labelledby`, kategorichips 44 px mod proteinchips 36 px, præcis to aktive chips ved `?protein=ingen`, intet vandret overløb ved 320/768/1280.
- Opsætningen: feltet `Allergener i husstanden` med de otte allergener i to kolonner à 146×52 px og 8 px mellemrum; valget gemmes i `gaffel-setup-v1` som `allergens`, overlever reload, vises i trinopsummeringen ("· 2 allergener") og i opsummeringskortet (`allergener: mælk, nødder`), og bliver stående når antal børn sættes til 0.
- Copy: alle seks gamle sætninger er væk, alle seks nye står præcis én gang; `henter avis …` er blevet `læser avis …`. Syv skærme render uden `undefined`/`NaN`.
- Vandret overløb er målt side for side mod versionen fra 17. november: identisk på alle syv skærme og alle tre bredder, så runnet har ikke indført noget. `index.html` har 10 px overløb ved 320 px — det gjorde den også før.

Kendt skønhedsfejl: ved 320 px bredde ombryder proteinrækken, så `Vegetar` havner under labelen i stedet for under de øvrige chips. Ikke et brud, men det bør rettes i et senere run frem for i hånden.

Rækkefølgen er: run → min gennemgang af de syv skærme med målinger → din godkendelse → først derefter kodefasen.

1. **Rabatlinjerne på bonen.** Tre af de 14 linjer skal vise listepris, rabat og nettosum (`Kyllingebryst · Liste 34,95 · Lidl Plus −5,00 · 29,95`), og den underliggende aritmetik skal stå i klartekst over listen: **Varer 259,00 kr − rabatter 12,00 kr (3 linjer) = 247,00 kr**. Det gør den aritmetiske gate synlig i stedet for at være en påstand, og allokeringen er uændret 176,45 + 70,55.
2. **To aktive filtre var tvetydige.** Rækken med `Alle proteiner / Vegetar` skal have en lille `PROTEIN`-label og mindre chip-højde, så det fremgår at `Alle` i kategorirækken og `Vegetar` i proteinrækken er to dimensioner, ikke dobbeltvalg i én gruppe.
3. **Allergener i husstanden.** Opsætningen skal have et eget felt (2×4, de otte hyppigste af EU-14) med teksten "Hårdt filter: retter med allergenet skjules helt", gemt i `gaffel-setup-v1`. Børnefilterets `Uden nødder` fjernes — et allergen skal ikke være et separat, blødt filter ved siden af det rigtige. Antallet skal vises i trinopsummeringen ("2 voksne + 1 barn (Sommer) · 2 allergener") og i kvitteringsskærmens opsummering.
4. **Copy der lovede for meget.** Seks sætninger siger at *gaffel* læser butikkernes aviser. De skal sige at gaffel bruger *de tilbud, du har hentet ind* (forside, opskrifter ×2, ugestart ×2, indkøb), og loader-linjen "henter avis …" bliver "læser avis …". Det er den samme begrænsning som 7.8/7.9, bare i brugergrænsefladen — og den dag en godkendt kilde kommer ind, er det kun copy der skal tilbage.

Rækkefølgen er: run → min gennemgang af de syv skærme med målinger → din godkendelse → først derefter kodefasen.

### 1.12 Opskrifterne skrives af husstandens model — ikke af os

Besluttet 2026-11-26. **Vi forfatter ikke opskrifter.** En ret i ugens plan er et *fundament*: navn, kategori, protein, køkken, tid, sværhedsgrad, sæson, børnenote, hvilke tilbudsvarer den bygger på, prisgrundlag. Ingredienser og trin skrives af husstandens model, første gang opskriften åbnes, ud fra fundamentet, opsætningen, kurven, pantry, indkøbslisten og de tilbud husstanden selv har hentet ind. Kontrakten er `{ servings, ingredients[{n,q,u,key}], steps[{t,d,timerSec}], tips[], allergens[], removed[] }`.

Tre regler følger af det:

1. **Allergener håndhæves efter generering.** `applyAllergenFilter` i `assets/gaffel.js` fjerner ingrediensen og rapporterer den i `removed`, som vises som "Fjernet: fløde — mælk er husstandens allergen". En prompt der beder modellen lade være, er et håb; en validator er en garanti. Samme mekanisme skal ligge server-side i den rigtige app, og et brud skal forkaste eller omskrive — ikke blot advare.
2. **Sallings data må ikke gennem en model** (§7.8/§3.3). Salling-kilder kan informere prisvisning, men ikke prompten; generation må kun bygge på husstandens egne importerede tilbud.
3. **Provenance er altid synlig.** "Skrevet 26. nov 11:36 · ud fra din kurv og 8 tilbud" står i `.mono` under hero i både opskriftsvisning og madlavningstilstand. En genereret opskrift uden synligt ophav er en påstand.

Banken er samtidig degraderet: `opskrifter.html` hedder nu "Find en ret", står ikke i navigationen (seks punkter tilbage), har kompakte rækker og én handling pr. ret — "Vælg til <dag>". Vejen til opskriften går fra ugebrættets dag-kort: `index.html` → `opskrift.html?dag=<man|tir|…>` → `&kok=1`. To tryk.

Kørt som to runs med **`nous:deepseek/deepseek-v4.1-flash-1017`**: `bb60bccb-beaf-479f-83a5-ad9a6aefe3b1` (opskriftsvisning + madlavningstilstand + degradering af banken, 5 artefakter) og `5f37b8c8-722c-4e67-a75d-b0aac8f29609` (reparation af layoutspring og note, 1 artefakt). Begge `deliverableValid: true`, modellen læst fra `data/runs/<id>/state.json`.

Målt i browseren efter reparationen: `#page` er identisk i `generating` og `ready` (0 px ved 320/390/768/1280), også gennem en rigtig generering hvor loaderen løftes; fem tilstande render uden `undefined`; portionsstepper 44×44 skalerer mængder og totalpris med uændret pris pr. portion; "Byt" åbner dialog med prisdelta og rører kun én linje; allergen-kontrollen fjerner fløde og grana padano ved `Mælk`; nedtællingen går 15:00 → 14:57 → 14:55 hen over et trinskift, og ← →/Esc virker; intet vandret overløb ved 320/390/768/1280.

Kendte begrænsninger i prototypen: kun seks retter har en eksempel-draft (de øvrige 42 får en tynd `synthesizeDraft` med fem linjer og ingen timers — det er stativet for "modellen skrev den", ikke færdigt indhold); `?state=generating` er forbigående, fordi den kører den simulerede generering med fuldskærmsloader i ca. fire sekunder.

Rækkefølgen er: run → min gennemgang af de syv skærme med målinger → din godkendelse → først derefter kodefasen.

### 1.13 Rettens navn er trykfladen — og bonen peger på ugen, ikke på en ret

Besluttet 2026-11-26, efter at ugebrættet blev gennemgået på mobil. Rettens navn i `.week__name` stod som et `span` på 22 px, og det eneste klikbare var et 14 px-link under rækken. På en telefon trykker man på navnet, og der skete ingenting. Navnet er nu selv linket til `opskrift.html?dag=<dag>`, "Åbn opskrift" står under som den synlige anvisning, og begge peger samme sted. Navnet er stadig `Instrument Serif` 22 px uden understregning — det skal læses som en overskrift, ikke som et hyperlink — men har 44–54 px klikhøjde og synlig fokusring ved Tab. Samme regel i `ugestart.html`s forslagsrækker: titlen er linket, knapperne "Beholdt/Skift" er urørte, og der lægges ingen klikflade oven på dem.

**Bonen får ingen opskrift-link pr. linje.** En bonlinje ("Kyllingebryst") kan høre til flere af ugens retter, så et link pr. linje ville være en påstand data ikke bærer. I stedet står ét link, "Se ugens retter", i `.receipt__meta` ved sektionens overskrift og fører til ugebrættet. Bonens geometri blev målt før og efter og er uændret: 14 linjer à 52 px, vertikal midte mellem segment og priskolonne delta 0, aritmetiklinjen 259,00 − 12,00 (3 linjer) = 247,00 intakt. Det er den rigtige byttehandel: vejen tilbage findes, men bonen mister ikke sin rytme for at få den.

`inspiration.html` linker fortsat ikke til opskrifter, og det er med vilje. Inspiration er fladen hvor man bliver inspireret og vælger en ret til en dag; opskriften hører til de retter man har valgt. Et katalog-link derfra ville genindføre den opskriftsbank som §1.12 fjernede.

Kørt som ét run med **`nous:deepseek/deepseek-v4.1-flash-1017`**: `ce464efc-0173-4ed0-b744-43999fba6eae`, `deliverableValid: true`, 3 artefakter (`index.html`, `ugestart.html`, `shopping.html`); `assets/gaffel.css` og `assets/gaffel.js` blev ikke rørt, og der kom ingen nye farver eller komponenter. Målt efter: 8 links i ugebrættet (navn + anvisning pr. dag, samme `dag=`-parameter), rækkehøjder 145 px uændret, navnet 54 px højt ved 390 og 44 px ved 320, forslagstitler 49–74 px med `aria-label` der nævner både dag og ret, 0 px vandret overløb ved 320/390/768/1280, og Tab + Enter fører til `opskrift.html?dag=man`.

### 1.14 Coachen kan spørges inde i opskriften — og den kan ændre den

Besluttet 2026-11-26. Benjamin skal kunne stille spørgsmål, mens han står på et bestemt trin, og svaret skal kunne **ændre** opskriften eller planen — ikke bare være tekst. Coachen findes nu tre steder: i opskriftsvisningen ("Spørg coachen" i `.rec__acts`), som femte kontrol i madlavningstilstandens `.cook__nav` ("Spørg coachen om trinnet", kontekstchip "Trin 2 af 4 · <ret>" der følger trinnet), og på `copilot.html` som ét forslag om en bestemt ret ("Kan jeg gøre torsdagens kylling hurtigere?") der ændrer samme udkast.

Mekanikken er delt i to: et data-lag i `assets/gaffel.js` eksporteret som `G.coach` (`rawDraft`, `draft`, `getEdit`/`setEdit`, `minutesOf`, `provenance`, `promptsFor(ctx)`, `buildSpec(query, ctx)`, `thursdayAction`) og et UI-lag bygget på `.coach__*`-komponenterne. Handlinger bruger samme `{ label, run() }`-kontrakt som copilot-siden allerede havde, så en coach-ændring er den samme slags hændelse som en copilot-ændring — ikke et parallelt system. Kvitteringen erstatter knappen ("Anvendt på opskriften"), og "Fortryd" genskaber præcis den ene tidligere værdi i ti sekunder.

Tre regler gælder også her: `applyAllergenFilter` kører igen efter enhver coach-ændring (målt: efter et byt af mandag og fredag blev "Fjernet: fløde og grana padano — mælk er husstandens allergen" vist for den nye ret), kvitteringen viser de **skalerede** mængder som ingredienslisten ("Fløde 190 ml → Madlavningsfløde 18 % 150 ml" ved 3 portioner), og panelets hoved med kontekstchip og luk-knap står fast, mens kun tråden scroller.

**UX-dødenden rettet samme dag:** de store retkort på `index.html` havde kun "Lås op" og "Skift ret" — ingen vej ind i retten. Nu står "Se ret" som primær handling på alle fire kort (44 px, aktiv også når dagen er låst). Det var den anden flade med samme fejl; den kompakte ugebræt-række var den første (§1.13). Reglen er generel: **en flade der viser en valgt ret skal altid have en vej ind i den, og den vej skal hedde noget man kan gætte.**

Kørt som tre runs, alle med **`nous:deepseek/deepseek-v4.1-flash-1017`**:
- `465ab4cb-f572-4de5-8a20-59453aabb1c5` → `3518a3bb-b075-4efe-83eb-fd45834cac7a` (coach-UI i opskriftsvisning og kogetilstand, `deliverableValid: true`, 1 artefakt)
- `ccffc4de-cd78-4e12-98e3-2f7807417dff` (fire målte fejl i panelet: fast hoved, slør bag bundarket, skalerede tal i kvitteringen, fokusring med mellemrum; `deliverableValid: true`, 2 artefakter)

Et fjerde run med **`nous:google/gemini-4-carbon`** (`10f135ba-422c-4ee7-ab4e-27e3f3955ea3`) blev dræbt efter ca. 22 minutter: `AGENT_EXECUTION_FAILED`, `json-rpc id 4: Internal error`, `SIGTERM`, `deliverableValid: false`, 2 artefakter. Det nåede at levere "Se ret" på retkortene og hele coach-data-laget i `assets/gaffel.js` plus 37 `.coach__*`-regler i CSS'en — men ingen UI. Arbejdet blev verificeret og **genbrugt** i stedet for rullet tilbage: siderne svarede rent, `node --check` var grøn, og "Se ret" målte korrekt. Læren er, at et afbrudt run ikke er det samme som et ødelagt run — mål før du reverterer.

### 1.15 3D-fladerne: tidsbåndet, tallerkenen og koreografien

Besluttet 2026-12-07, efter en grill-session på planen om at færdiggøre designet før koden. Seks beslutninger blev låst: (1) en flade er færdig når Benjamin har set den ved 390 og 320, §1.15 er skrevet og der ikke står åbne kosmetiske punkter tilbage; (2) første kodewelle er kerneflowet `index` → `opskrift` → `kok` → `shopping` plus `ugestart`, mens de fire sekundære flader venter; (3) 3D færdigdesignes nu og kodes først i v2; (4) de 42 af 48 retter der kun har `synthesizeDraft` er en **dataopgave** i kodefasen, ikke en designopgave — kogetilstanden vises med `?dag=fre`, som har en fuld draft; (5) `opskrifter.html` bliver som sekundær flade uden nav-punkt (jf. §1.12); (6) ingen nye flader i v1 — ingen prisbog, indstillinger eller kvitteringshistorik.

**Tidsbåndet var det største designproblem.** Før: et canvas på 620×297 i fem mørke, lodret stablede ellipser, hvor det nederste blev skåret af skærmens underkant, og hvor man ikke kunne aflæse forløbet. Efter: en flad vandret tidslinje — 688×117 ved 1280, 358×110 ved 390, 288×104 ved 320 — med fem segmenter hvis bredde følger trinnets varighed. Målt i viewBox-enheder: 63 / 118 / 196 / 137 / 63, altså cirka tre gange forskel mellem det længste og det korteste trin. Afsluttede segmenter er fyldt i terrakotta, det aktive har en hvid markør med rød spids over sig, kommende er dæmpede, og intet er skåret af. Båndet er fortsat `aria-hidden="true"`; trinnets nummer og navn findes som tekst ved siden af, så der er ingen information der kun findes i 3D.

**Tallerkenen** i tom-uge-tilstanden fik en synlig oval kant med rød streg og et blødt skyggefald, en flødekarton med gavltop, rygfold og mørkeblåt mærkebånd i stedet for en kasse, og tre blade med stilk lagt oven på de øvrige ingredienser. Den statiske SVG (`staticSvgMarkup()`) blev rettet i samme run, så `prefers-reduced-motion: reduce` viser den samme karton og de samme urter — en 3D-rettelse uden den tilsvarende SVG-rettelse tæller ikke som færdig.

**Koreografien** bruger kun de eksisterende tokens: segmenterne tegnes i rækkefølge med `--stagger` (60 ms) mellemrum, hvert segment fyldes over `--dur-3` (320 ms), og markøren sætter sig over det aktive trin over `--dur-2` (200 ms). Tallerkenen roterer én gang og lægger sig til ro; intet gentager sig selv, og intet kører på en timer.

**Rammer der holdt, målt:** API-kontrakten er uændret — `GaffelTimeline.mount(el, stepCount, { threeSrc })` returnerer `setStep(index, immediate)` og `destroy()`, og `opskrift.html` kalder den med `draft.steps.length`; `mountPlate`/`unmountPlate` kaldes som før. Nul hex- og `rgb()`-literaler i `gaffel-timeline.js` og `gaffel-plate.js`, 0 px vandret overløb ved 320, 390 og 1280, og 0 canvas tilbage ved reduced motion (båndet bliver SVG med samme segmentbredder).

**Modelerfaringen er værd at huske:** `nous:google/gemini-4-neon` og `-carbon` dræbes i ACP-laget efter ca. 40 sekunder med `agent_protocol_error` (0 artefakter, ingen filændringer). Den direkte Google-vej virker derimod: `gemini:gemini-4-neon` via `GEMINI_API_KEY` kørte to runs til `deliverableValid: true` og skrev 12,8 KB + 7,6 KB ny kode. `nous:deepseek/deepseek-v4.1-flash-1017` er fortsat standarden for mekaniske rettelser.

Kørt som to runs med **`gemini:gemini-4-neon`**:
- `56e29d9d-aa8d-468a-825c-c2cc181533da` — tidsbånd, tallerken, koreografi, reduced motion (`succeeded`, `deliverableValid: true`, 5 artefakter)
- `df5bf744-d3cf-4b68-a3fe-e10c944a4f4c` — flødekartonen og krydderurterne, 3D og SVG (`succeeded`, `deliverableValid: true`, 2 artefakter)

### 1.16 Ugebrættet stod skævt med vilje — og det blev rettet

Besluttet 2026-12-07, efter Benjamin så ugebrættet på 1280 px og kaldte det "det der skrå design hvor det ikke er alignet". Årsagen var ikke tilfældig: `@media (min-width: 1024px) { .dish:nth-child(even) { padding-left: 7vw } }` skubbede hver anden række, så titlen startede på x=221 på række 1 og 3, men x=300 på række 2 og 4. Samme fr-baserede grid gjorde illustrationen 168 px på de lige rækker og 152 px på de skæve.

To fejl mere fulgte af samme blok: `.dish__side` var en 3fr-kolonne på ca. 250 px, mens de tre handlinger krævede ca. 268 px — så "Skift ret" ombrydrede eller ikke alt efter hvor lang rettens titel var (mandag tre på én linje, tirsdag to plus en). Reglen er nu: **forskydningen er fjernet, illustrationen er fast 168×168 px, og handlingerne har samme form på hver række** — "Se ret" + "Lås op" på første linje, "Skift ret" på anden, styret af et grid og ikke af `flex-wrap`.

Målt efter rettelsen ved 1280 px: titel x=221 på alle fire rætter, illustration 168×168 px ved x=752 på alle fire, pris x=952, og knapperne på samme koordinater på hver række. Ved 320 og 390 px: 0 px vandret overløb, titel x=20, samme knapform (illustrationen er skjult under 1024 px — eksisterende regel, ikke en ny).

**Det der stadig er åbent:** stregtegningerne selv. Skålen er frontal med damp, forårsrullerne i 3/4-perspektiv, og detaljegraden er forskellig, fordi hver illustration er tegnet for sig. Det er en tegneserie-opgave med sin egen stregspecifikation — ikke en layoutopgave — og den er ikke kørt endnu.

### 1.17 Illustrationen følger retten — ikke pladsen

Besluttet 2026-12-07, efter Benjamin opdagede at han kunne skifte suppen ud med en pizza og beholde suppeskålen som illustration. Årsagen var ren kode: `var ART = { 1: …, 2: …, 3: …, 4: … }` var nøglet på **pladsnummeret**, og `row()` skrev `ART[d.id]` — altså på dagen, ikke på retten. Ny rækkefølge: `artFor(G.dayName(d))` slår op på rettens navn via `ART_RULES` (ti regler, prioriteret så `rulle` kommer før `kød` og `fiskefrikadel` før `kød`) og falder tilbage på `tallerken` — aldrig en tom flade.

Samme run gav sættet én stregstil: ti motiver (pizza, suppe, rulle, pasta, brød, salat, fisk, kød, grønt, dessert) plus `tallerken`, alle i `viewBox="0 0 120 120"`, `fill: none`, `stroke: currentColor`, `stroke-width: 1.6`, rundede hjørner, motivet fyldende ca. 84×84 px. **Ansigterne er væk** — forårsrullen havde et lille smil i enden, hvilket var en af grundene til at sættet ikke læste som én familie.

Målt efter: alle fire rætter viser nu fire forskellige motiver der passer til deres navn (skål, ruller, fad med kylling, pande med kødboller). Skiftetest kørt i browseren: mandag låst op, “Skift ret”, valgt “Pizza med salsiccia, fennikel & mozzarella” — illustrationen skiftede fra skål (`M22 49c0 25…`) til pizzasnit (`M98 51A42 25…`) i samme rendering. Aligneringen fra §1.16 holdt: titel x=221, illustration 168×168 px og samme knapgeometri på alle fire rætter ved 1280, 0 px overløb ved 320 og 390.

Modellerfaring fra dagen, værd at huske: `nous:deepseek/deepseek-v4.1-flash-1017` fejlede midt på dagen med `agent_protocol_error` på to ellers ens opgaver, mens `gemini:gemini-4-neon` kørte fire runs igennem uden fejl. Nous-stien fejler altså ikke kun for `google/*`-modeller.

---

## 2. Andet guld — verificeret 2026-11-24

Kriteriet for at komme på listen: det løser et behov Gaffel faktisk har, det er nutidigt nok til at være værd at kunne tale om, og det har en klart defineret grænse.

| # | Værktøj | Version | Behov i Gaffel |
|---|---|---|---|
| 2.1 | Vercel AI SDK (`ai`, `@ai-sdk/react`, `@ai-sdk/openai-compatible`) | 7.0.181 / 4.0.186 / 3.0.94 | Copilot med BYOK, streaming |
| 2.2 | Serwist (`@serwist/next`) | 9.5.15 | PWA + offline indkøbsliste |
| 2.3 | Drizzle ORM + better-sqlite3 | 0.45.4 / 13.2.0 | Typet lokal SQLite + migrations |
| 2.4 | React `<ViewTransition>` (i React 19.3 / Next 16.4) | indbygget | Side- og kort-overgange |
| 2.5 | NumberFlow (`@number-flow/react`) | 0.6.2 | Levende priser (198,35 → 234,80) |
| 2.6 | `skills` CLI | 1.9.0 | Repoet leverer selv agent-skills |
| 2.7 | Server Actions + `useOptimistic` | indbygget | "Lås uge" uden ventetid |

### 2.1 AI SDK — kerne fra start

Copilot er en hovedfunktion i Gaffel, ikke et tilvalg: den skal læse ugen, foreslå retter ud fra tilbudsaviser og husstandens præferencer, og svare på "hvad kan jeg lave i denne uge?". Derfor er AI SDK med fra første commit — ikke tilføjet senere som pynt.

Besluttede versioner: `ai` 7.0.181, `@ai-sdk/react` 4.0.186, `@ai-sdk/openai-compatible` 3.0.94.

**Nous Portal som udbyder — verificeret 2026-11-24** i `~/.hermes/config.yaml`:

```
provider: nous
base_url: https://inference-api.nousresearch.com/v1
```

Den bruges som standardudbyder gennem `createOpenAICompatible({ baseURL })`. Dermed er samme kodevej også vejen til alle andre OpenAI-kompatible endpoints, og BYOK bliver et spørgsmål om konfiguration, ikke om kode.

**Arkitektur:**

- Copilot-samtalen kører i en route handler (`app/api/copilot/route.ts`) og streames til `useChat` i klienten. Nøgler forlader aldrig serveren.
- Udbyder og model vælges i en lille factory (`lib/ai/provider.ts`) ud fra husstandens indstillinger; ukendt udbyder = fejl, ikke stille fallback.
- Modellen får **læseværktøjer** over den lokale database (ugens retter, priser, tilbud, lager) — ikke skriveadgang. Alt der ændrer ugen kræver et klik fra brugeren.
- Prompten bærer husstandens kontekst (antal voksne/børn, butikker, "har hjemme", historik) som struktureret data, ikke som prosa der skal parses tilbage.

**Grænse:** ingen model i prisberegning, uge-validering eller bon-afstemning. Modellen må *foreslå*; aritmetikken er deterministisk kode, så tallene altid kan efterprøves. Nye nøgler lander i `.env.local` **og** Vercel-prod — aldrig kun det ene sted.

**AI SDK 7 er ikke kun `useChat`.** Versionen (juni 2026, nu 7.0.181) har tre ting der er værd at kende for Gaffel:

- **`WorkflowAgent` + `@ai-sdk/workflow`:** varig, genoptagelig agent-kørsel der overlever genstarter og afbrydelser, med indbyggede godkendelser. Det er præcis formen "planlæg ugen i tre trin → brugeren godkender → ugen låses" har, hvis Copilot senere skal gøre mere end at svare.
- **Typet tool-kontekst:** værktøjerne får delt, typet kontekst i stedet for at grave i global state — mindre overraskelse i et system hvor modellen kun må læse.
- **Telemetri:** indbygget sporing pr. kald, så token-forbrug og fejl kan måles i stedet for gættes. Relevant for BYOK-brugere der betaler per token.

Begynd med `useChat` + route handler; ryk til `WorkflowAgent` når Copilot får flertrinshandlinger med godkendelse.

**CV:** "streaming Copilot med multi-provider BYOK via OpenAI-compatible endpoints, værktøjskald mod lokal SQLite og nøgler der aldrig forlader serveren." AI SDK er branchens standard for streaming-chat i React, så det er både et ærligt og et genkendeligt punkt.

### 2.2 Serwist — PWA der virker i butikken

Indkøbslisten bruges i en SuperBrugsen-kælder med dårlig dækning. Serwist er den vedligeholdte afløser for `next-pwa` (som er forladt), med App Router-understøttelse og precache af app-skal.

**Grænse:** caches kun app-skal og statiske data. Priser og tilbud må aldrig serveres fra cache uden tidsstempel — en forkert pris i butikken er værre end ingen pris.

**CV:** "offline-first PWA med service worker-precaching og eksplicit cache-strategi pr. datatype" — det er et spørgsmål der kommer i næsten hver frontend-samtale.

### 2.3 Drizzle + better-sqlite3

Lokal SQLite er allerede besluttet. Drizzle giver typet schema, genererede migrations og SQL man kan læse — modsat en ORM der skjuler hvad der sker.

**Grænse:** ingen databaseadgang i client components; kun via server actions/route handlers. `better-sqlite3` er synkron og egner sig ikke til at blokere request-tråden med tunge joins — hold forespørgslerne små.

**CV:** "typet SQL-lag med migrations" slår "brugte en ORM".

### 2.4 React View Transitions

Ifølge Next.js-dokumentationen (opdateret 18. november 2026) virker view transitions i App Router **uden konfiguration**, og React 19.3 indeholder `<ViewTransition>` og `addTransitionType`. Det er præcis den slags overgang Gaffel mangler: opskriftskort → opskriftsdetalje som morph, uge-skift som retningsbestemt slide.

**Grænse:** kun hvor det kommunikerer noget (samme element, gå dybere; frem/tilbage). Ikke som pynt på hvert klik, og altid med reduced-motion-fallback. Browserstøtte varierer — uden støtte skal appen bare virke uden animation.

**CV:** en API der er måneder gammel og som de fleste ansøgere ikke har rørt. Der findes en agent-skill til den: `npx skills add vercel-labs/agent-skills --skill vercel-react-view-transitions`.

### 2.5 NumberFlow — levende priser

Butiksskift ændrer 234,80 → 198,35. NumberFlow animerer cifrene korrekt (inkl. `tabular-nums` og locale), hvilket er mærkbart bedre end at re-rendere teksten.

**Grænse:** kun tal der faktisk ændrer sig. Reduced motion respekteres.

**CV:** lille, men et konkret eksempel på "animation med et formål" frem for animation som dekoration — det er præcis den sondring design-interviews tester.

### 2.6 `skills` CLI — repoet lærer agenten sin egen stack

`npx skills add …` installerer skills som ui-sdk's og view-transitions ind i repoet, så coding-agenten læser den korrekte API-dokumentation frem for at gætte. Kombineret med `AGENTS.md`-noten i 1.3 er det en reproducerbar opskrift: klon repoet, agenten ved hvordan stacken bruges.

**CV:** "agent-ready repository" — skills, AGENTS.md, og en QA-gate der kan køres af en agent. Det er et 2026-kompetencesignal, ikke et 2020-et.

### 2.7 Server Actions + `useOptimistic`

"Lås uge" og "tilføj til uge" skal føles øjeblikkelige. Optimistisk UI med server action som sandhed, og rollback ved fejl. Ingen bibliotek — men et mønster der er værd at gøre rigtigt og omtale.

### 2.8 Kvitteringsparseren — danske kæder, ikke én universel regex

Gaffel kører **kun danske butikker** i v1. Det gør omfanget håndterbart, men det gør ikke én parser mulig: hver kæde har egen kolonneorden, egne rabatlinjer (`Rabat`, `Tilbud`, `-`), egne momsmarkeringer og egen footer. En universal-regex der "læser danske bonner" vil fejle stille på den tredje kæde.

**Arkitektur:**

- **Én konfiguration pr. kæde** (`lib/receipt/chains/netto.ts`, `rema1000.ts`, `lidl.ts`, …): layout-hints, kolonneorden, hvordan rabatlinjer ser ud, hvordan totalen markeres, og et lille sæt fixtures (rigtige boner, anonymiserede).
- **Fælles motor** der bruger konfigurationen; ny kæde = ny fil + fixtures, ikke ændret motor.
- **Aritmetisk gate:** `Varer − Rabatter = SUM` skal stemme på øre. Gør det ikke, afvises resultatet og brugeren får manuel indtastning — den regel er hele grunden til at feature'en kan bruges i virkeligheden. Prototypen har allerede tallene der skal reproducere: 176,45 + 70,55 = 247,00.
- **Usikkerhed vises:** linjer under en konfidenstærskel markeres til gennemsyn, ikke skjules.

**Kæder i v1:**

| Niveau | Kæder |
|---|---|
| Primære (fixtures + tests) | Netto, REMA 1000, Lidl, Føtex, Bilka, 365discount |
| Sekundære (konfiguration, lettere test) | SuperBrugsen, Kvickly, Brugsen/Dagli'Brugsen, MENY, SPAR, Min Købmand, ALDI |
| Long tail | Løvbjerg, ABC Lavpris, Fleggaard, Calle, Otto Duborg, Poetzsch — via generisk konfiguration, tilføjes når en rigtig bon foreligger |

**Privatliv:** boner indeholder butik, tidspunkt og hvad husstanden har købt. Alt bliver lokalt i SQLite; ingen bon-billeder eller linjer sendes til en model medmindre brugeren aktivt vælger det, og aldrig til et endpoint der logger dem.

---

## 3. Bevidst fravalgt

| Fravalgt | Hvorfor |
|---|---|
| TanStack Query | Server components + lokal SQLite gør den overflødig; den ville kun tilføje en cache ved siden af databasen |
| Tesseract.js (7.0.0, sidst opdateret dec. 2025) | Kvitterings-OCR på termopapir er svært, og pakken er et år gammel. Mål først: manuel indtastning + parser til `Varer − Rabatter = SUM`, og kun hvis det ikke er nok, en vision-model via AI SDK |
| shadcn/ui, Radix, base-ui | Konkurrerer med ui-sdk om samme lag. Vælges kun som exit (1.8) |
| Tailwind i første iteration | Se rammerne i afsnit 0 |
| Storybook | Endnu en byggeflade; wrappers + en `/dev/ui`-rute dækker behovet |
| WebMCP nu | Kræver en agent som modpart (1.7) |
| Nye test-frameworks | Gate er build + typecheck + a11y-tjekliste. Playwright kan komme senere, når flows er stabile |

---

## 4. Rækkefølge ved kodestart

1. `npx create-next-app@latest . --yes` (Next 16, React 19, TS, App Router).
2. Portér `assets/gaffel.css` → `app/globals.css` og udtræk `design/tokens.css` fra prototypens `:root`. **Gate:** ingen hex i komponenter, kun `var(--…)`.
3. Sæt lag-rækkefølgen (1.4) og verificér at ui-sdk's CSS ikke slår tokens.
4. Installér ui-sdk pinnet + skills (1.3). **Gate:** `next build` grøn.
5. Byg **én** wrapper: `recipe-search.tsx` (Combobox). Kør a11y-tjeklisten (1.9). **Gate:** alle 8 punkter.
6. Byg `chip-group.tsx` og `day-picker.tsx` samme vej. **Gate:** samme liste + screenshot-baseline.
7. Drizzle + schema, derefter **AI SDK som kerne** (provider-factory, `/api/copilot`, `useChat`), og til sidst Serwist. Copilot er en hovedfunktion: den skal stå færdig sammen med uge-brættet, ikke bagefter.

Hvis trin 5 ikke kan bestå tjeklisten, er det signalet om at bruge base-ui i stedet — og det er billigt at opdage på det tidspunkt, fordi der kun findes én wrapper.

---

## 5. Afgjort, og hvad der stadig er åbent

**Afgjort i denne runde:**

1. **CSS:** uden Tailwind — håndskrevet CSS med tokens + CSS Modules (afsnit 0.1).
2. **Nous Portal-baseURL:** `https://inference-api.nousresearch.com/v1`, verificeret i `~/.hermes/config.yaml` 2026-11-24 (afsnit 2.1).
3. **Butikker:** kun Danmark i v1; primære kæder med fixtures, sekundære med konfiguration, long tail når en rigtig bon foreligger (afsnit 2.8).

**Stadig åbent — og det skal afgøres før Trin 7, ikke efter:**

1. ~~Hosting af den lokale database~~ **Afgjort 2026-11-25:** vi vælger (a) — `better-sqlite3` og selvhost til udvikling og personlig brug. Turso/libSQL eller ren browserlagring bliver først aktuel den dag Gaffel skal deles med andre; Drizzle-skiftet er lille nok til at vente til da. Ingen deploy-arkitektur bygges på spekulation.
2. **Første rigtige bon-fixture.** Parserens kvalitet afhænger af rigtige boner, ikke opdigtede. Én anonymiseret bon fra Netto, REMA 1000 og Lidl er nok til at starte.
3. **Standardmodel for Copilot.** Vælges når provider-factory'en skrives; den skal ikke pinnes i dokumentationen, men i konfiguration — samme regel som for Hermes' egne modeller.

---

## 6. Repoet, offentligheden og agent-harnesset

### 6.1 Hvad der bliver offentligt

Repoet er tænkt offentligt, og **alt i git er læsbart for alle**. Det betyder:

| Fil | Offentlig? | Begrundelse |
|---|---|---|
| `docs/kodefase-beslutninger.md` (dette dokument) | **Ja** | Det er bevis på beslutningstagning — målinger, afvejninger, hvad der blev valgt fra og hvorfor. Det er den slags fil der gør et hobbyrepo troværdigt. |
| CV- og ansøgningsmateriale | **Nej** | Flyttet 2026-11-25 til det private jobstack-repo (`documents/projekter/gaffel-cv-materiale.md`). Afsnit 1.10 her peger derhen. |
| Bon-fixtures | **Kun anonymiserede** | Butik, dato og hvad husstanden har købt er persondata. Beløb og linjestruktur er nok til at teste parseren. |
| `.env.local`, nøgler | **Nej, aldrig** | Gælder også eksempel-filer: `.env.example` med tomme værdier, intet andet. |

Reglen er den samme som for de andre offentlige repoer: kode, beslutninger og anonymiserede fixtures ud; ansøgningsmateriale, persondata og nøgler ind.

### 6.2 Skills — i repoet og i Hermes

**I repoet** (committes, så alle agenter får samme kontekst):

```bash
npx skills add vercel-labs/ui --skill ui-sdk
npx skills add vercel-labs/agent-skills --skill vercel-react-view-transitions
```

`SKILL.md`-formatet blev open standard i slutningen af 2025 og er pr. marts 2026 adopteret af 32 værktøjer (Claude Code, Codex, Cursor, Copilot, Gemini CLI, Goose, Amp …). At committe skills betyder at OpenCode, Codex og en fremtidig agent læser den samme, korrekte API-dokumentation i stedet for at gætte.

**I Hermes** mangler der én skill: `gaffel-dev`. Den skal indeholde det der ellers skal genlæses hver session:

- Gates: `next build` + `tsc --noEmit` + a11y-tjeklisten (1.9) + screenshot-baseline.
- `tokens.css` som eneste farvekilde; ingen hex i komponenter.
- Wrapper-konventionen (1.2 regel 3 og 5) og hvad der må importeres hvor.
- Bon-invarianten `Varer − Rabatter = SUM` som hård gate.
- At ui-sdk er pinnet og hvor exit-planen står.

### 6.3 Agent-harnesset omkring projektet

2026-litteraturen er entydig på ét punkt: **en agent er model + harness**, og kvaliteten afgøres af harnesset — gates, kontekst, tilladelser, review — ikke af modellen alene. Gaffels harness er `/oc-issue`-pipelinen: brief med verbatim regler, kodeagent, uafhængig QA-model, grøn gate, derefter merge.

To ting der er værd at tilføje i praksis:

1. **En lille eval-suite af rigtige briefs.** Ikke 100 syntetiske tests, men 10–15 opgaver hentet fra det der faktisk går galt (fx "tilføj kategori-filter til opskrifter", "parse en Netto-bon", "ret fokus i day-picker"). Målet er at se om coder + QA leverer en grøn gate uden menneskelig indblanding — og at opdage når et model- eller harness-skift gør det dårligere. Sammenlign kun inden for samme harness-version; ellers måler man to ting på én gang.
2. **Gate proportional med blast radius.** Ren CSS og tekst: build + typecheck. Nyt library, schema eller auth: HermaGuard + en gennemlæsning af diffen før merge. Det er allerede reglen i den eksisterende pipeline — den skal bare følge med over i Gaffel.

### 6.4 WebMCP — hold øje, byg ikke nu

Chrome og Edge kører WebMCP som origin trial (Chrome 146+, Edge 153), og kun **Tools** er understøttet — ikke resources eller prompts. ui-sdk understøtter allerede broen, så den dag Chrome ruller det ud, er Gaffel klar hvis agent-broen (1.7) er slået til. Indtil da: ingen kode, ingen `data-agent-*` i produktion.

---

## 7. Hvordan Gaffel kører — distribution, husstande og adgang

### 7.1 Det der allerede blev aftalt i designfasen

Quick-Setup-skærmen i prototypen er bygget som **tre trin**, og de tre trin er i praksis aftalen:

1. **Husstand & smagsprofil** — tællere for voksne og børn, børnefilter ("tag børneportion fra før chili"), fravalgte ingredienser.
2. **Supermarkeder & postnummer** — hvilke kæder husstanden faktisk handler i.
3. **BYOK AI-nøgle** — Gemini (gratis tier), Nous, OpenAI eller **lokal Ollama**.

Dertil: åbent GitHub-repo, self-hosted, ingen konto påkrævet for at komme i gang.

### 7.2 Hvad der *ikke* var besluttet — og anbefalingen

| Spørgsmål | Anbefaling | Hvorfor |
|---|---|---|
| **Data model** | **Multi-husstand fra dag ét:** `household_id` på hver tabel | Eftermontering er dyrt og rammer hver query. Koster næsten intet nu. |
| **Kørsel** | To tilstande af samme kode: (a) lokal/self-host, (b) hostet instans | Se 7.3. Forskellen skal være konfiguration, ikke en anden kodebase. |
| **Login** | **Intet login i v1** ved self-host. Ved hostet: magic link på e-mail, eller **husstands-invite-kode** til partneren | OAuth kræver app-registrering, verificering og redirect-URI pr. deployment — det dræber self-host-historien. Google-login kan tilføjes senere via better-auth, når nogen beder om det. |
| **BYOK** | Husstandens egen nøgle, **krypteret i hvile**, kun server-side. Plus en "AI fra"-tilstand | Alt andet i Gaffel virker uden model. Nøglen må aldrig i browseren, og Ollama-optionen gør det muligt at bruge appen helt uden at sende data væk. |
| **Allergener** | **Strukturerede, ikke fritekst** — EU's 14 allergen-kategorier + egne, pr. familiemedlem. Hårdt filter | En ret med allergen skal *udelukkes*, ikke vises med en advarsel. Fravalgte ingredienser ("ingen indmad") er blødt: rangeres ned, ikke fjernet. |
| **Børn** | `0..n` børn, ingen antagelse om at der er børn | Ingen børn = ingen børnefilter, ingen børnenoter i opskrifterne. Flere børn = portionsskalering og noter pr. barn. |
| **Tilbudsdata** | Hentes server-side | Kilden (Tjek/TilbudsTrolden) må ikke kaldes fra browseren, og et API-token hører ikke i klienten. Det er også derfor ren statisk hosting ikke er nok. |

### 7.3 De tre veje for venner og familie

1. **Hostet instans (den nemme for familien).** Ét domæne, magic link, én husstand pr. bruger, partneren inviteres med en kode. Kræver Turso/libSQL i stedet for `better-sqlite3`, auth og et sted at køre tilbudsjobbet. Konsekvens: indkøbsdata ligger på en server — så kræver det dataminimering, sletning og at bonbilleder aldrig sendes til en model uden samtykke.
2. **Self-host (den ærlige for dig og nørdede venner).** `docker run` eller `npx`, åbner `localhost:3000`, data i en lokal SQLite-fil, ingen konto. Det er den vej der matcher beslutningen i afsnit 5 (selvhost, `better-sqlite3`).
3. **GitHub Pages / statisk hosting (ikke muligt).** Der skal være en server til tilbudsdata, bon-tolkning og BYOK-nøgler. En statisk eksport ville flytte nøglerne ud i browseren og gøre parseren afhængig af klienten.

**Rækkefølgen bliver:** byg til (2) — det er din egen brug, det er billigst, og det er der hvor privatlivet er enkelt. Skriv koden så husstande og auth er et lag ovenpå (`household_id` i schema, al dataadgang gennem én repository-funktion), så (1) er en deploy-beslutning og ikke en omskrivning. Ingen auth i v1.

### 7.4 Husstandsmodellen i praksis

```
households      id, navn, postnummer, oprettet
members         id, household_id, rolle (voksen/barn), navn (valgfrit), fødselsår?
member_allergens id, member_id, allergen (EU-14 eller egen), alvorlighed (hard/soft)
household_prefs  household_id, butikker[], børnefilter, ugens aftener (3–5)
```

- **Portioner** skaleres fra antal medlemmer, ikke fra et hardkodet "2 voksne + 1 barn".
- **Allergener er medlemsniveau**, ikke husstandsniveau — ellers kan man ikke håndtere "ét barn tåler ikke mælk".
- **Alt andet** (ugeplan, indkøbsliste, prisbog, bonner) hænger på `household_id`.
- Deling: `household_invites` med kode og udløb; rollerne er `owner` og `member`.

### 7.5 Hvad der stadig skal besluttes

1. **Skal den hostede instans bygges i v1, eller først når nogen spørger?** Anbefaling: først når nogen spørger — men schema og dataadgang skal være klar til det.
2. **Login-metode ved hostet drift:** magic link eller husstands-invite-kode som eneste indgang? (Invite-kode alene er færrest friktionspunkter, men et mistet link betyder mistet husstand.)
3. **Samtykke til bon-billeder:** skal OCR kunne køre helt lokalt (Ollama vision / Tesseract) for de husstande der ikke vil sende bonnen nogen steder?

### 7.6 Hosting-topologi — samme mønster som Seerr

Verificeret 2026-11-25: maskinen kører allerede 12 containere (Prowlarr, Sonarr, Radarr, Portainer, **seerr** på :5055, Tautulli, Kometa, Watchtower …), `sleep 0` (sover aldrig på strøm), uptime 5 dage, og Tailscale Funnel eksponerer :443 → `127.0.0.1:9119`, :10000 (OpenDesign) og :8443.

**Beslutning:** Gaffel bliver endnu en container på samme maskine, med eget domæne/port — ikke på funnel-roden. Invitation sker som i Seerr: du opretter husstanden og giver et link/en kode. Ingen offentlig signup.

Tre ting der gør det *smartere* end bare "endnu en container":

1. **Portabilitet frem for binding.** Alt ligger i `docker-compose.yml` i repoet: SQLite som volume, alle hemmeligheder som env. Så er Mac'en et valg, ikke en arkitektur — den dag familien faktisk afhænger af det, er flytning til en lille VPS `docker compose up` på en ny maskine plus en kopi af volume't. macOS-opdateringer og genstarter er den reelle tilgængelighedsrisiko, ikke hardwaren.
2. **Cache-først tilbudsdata, opdateret dagligt.** Tabellerne `offers(chain, week, fetched_at)` og `assortment(chain, ean, price, seen_at)`: ét dagligt job pr. kæde pr. instans — ikke pr. husstand og ikke pr. sidevisning. Dagligt fordi tilbudsaviser ikke skifter samme ugedag i alle kæder, fordi priser ændres midt i ugen, og fordi madspildspriser skifter time for time. Appen læser altid fra cachen og virker offline; et fejlet job giver gamle data med synligt tidsstempel i stedet for en tom skærm.
3. **MCP ud af request-pathen.** MCP er et agent-protokol til dine egne værktøjer, ikke en produktions-API for en webapp: familiens app må ikke gå ned fordi Hermes eller en MCP-server ikke kører. Produktionsstien bliver `lib/offers/adapters/*.ts` med cache og fejltolerance; MCP kan bruges i *dine* arbejdsgange (fejlsøgning, udfyldning af huller). Kildens vilkår og rate limits skal respekteres — ét dagligt kald pr. kæde er både høfligt og billigt.

**Afklaret 2026-11-25:** Mac + Docker er fint til første fase, hvor det kun er egen husstand. VPS-flytningen er en senere operation, ikke en forudsætning for at gå i gang.

**Før noget eksponeres offentligt:** rate limiting på login/invite, secure cookies, HTTPS-only, ingen signup-rute.

**Verificeret 2026-11-25:** funnel-roden (`:9119`) er Hermes' web-UI og er bag auth — `/` → 302 til `/login?next=%2F`, `/login` svarer 200 med titlen "Sign in — Hermes Agent", `/api/sessions` og `/api/models` svarer 401, `/docs` og `/openapi.json` redirecter. Eneste åbne rute er `/api/health`, som kun returnerer `ok`, version og commit. Gaffel skal derfor have egen port og eget domæne — ikke genbrug af roden.

### 7.7 Datakilder: tilbud, sortiment og allergener

Der findes **ingen kilde der giver hele sortimentet for alle danske kæder** — indkøbspriser og sortiment er butikkernes egne data. Det der findes, er fire forskellige slags data, og de skal holdes adskilt:

| Kilde | Dækker | Giver | Dækker **ikke** |
|---|---|---|---|
| **Salling Product Suggestions** (officiel, gratis nøgle) | Bilka ToGo | Søgning på fritekst → rigtige varer **med pris**, EAN, billede, link. Også "lignende varer" og "købes ofte sammen" | Netto/Føtex-sortiment, tilbudsaviser |
| **Salling Anti Food Waste** (officiel) | Netto, Føtex, Bilka, Basalt | Varer med **EAN, originalpris, ny pris, rabat, udløbstid** pr. butik — ~10.000 varer dagligt | Fuldt sortiment, faste priser |
| **Tjek** (partner-API) | Alle kæder med tilbudsavis | Selve aviserne/katalogerne, som TilbudsTrolden bygger på | Sortiment, lager, faste priser |
| **Open Food Facts** (åben, gratis) | Barcode-opslag | Vareoplysninger pr. EAN: navn, mærke, **allergener**, kategori, næringsdata | Dansk dækning er huller: test-EAN `5704000474742` findes **ikke** |
| **Husstandens prisbog** (egen) | Præcis de butikker husstanden handler i | Hvad butikken faktisk fører, og hvad det koster — lært fra bonner | Varer husstanden aldrig har købt |

**Beslutning:**

- **Tilbudsaviser hentes ikke af Gaffel selv.** Tjeks vilkår forbyder det (§8.4 og §8.6, se 7.8). Tilbud kommer ind ad tre tilladte veje: brugerens egen avis-foto/indtastning, en JSON-import som brugerens eget værktøj har lavet, eller Tjeks skriftlige godkendelse.
- **Sortiment** hentes fra Sallings officielle API for de fire Salling-kæder — med deres kvote på **100 kald i døgnet pr. API**, loyalt gengivet og slettet senest en måned efter brug (§3.2–3.5).
- **Allergener** kommer fra vores egen opskriftsdata, og for købte varer fra EAN → Open Food Facts hvor varen findes; ellers markeres den som "ukendt" i stedet for at gætte. Et gæt på et allergen er værre end ingen oplysning.
- **Coop, REMA 1000 og Lidl har ingen offentlig sortiments-API.** Deres app-API'er er uofficielle, ændrer sig uden varsel og er ikke noget en app til familien skal afhænge af. De dækkes via brugerens egne tilbudsaviser og via prisbogen.
- **Prisbogen er grundsandheden** for hvad der findes i netop den butik husstanden handler i. Hver bon gør kataloget bedre — det er den eneste kilde der bliver stærkere af at blive brugt.

### 7.8 Vilkår: hvad må vi faktisk med tilbudsdata

Læst 2026-11-25, ordret fra kilderne. Dette er ikke juridisk rådgivning — det er de klausuler der afgør arkitekturen, og de skal læses igen hvis kilden ændrer vilkår.

**Tjek** ("Tjek – Terms & Conditions", `tjek.com/terms`, afsnit 8 "Terms for API & Integrations"):

| Klausul | Ordlyd, forkortet | Konsekvens |
|---|---|---|
| 8.2 | API må kun bruges til at levere de aftalte services **på kundens egne platforme**, defineret som platforme "owned and operated directly by the Customer" | Familien er tredjeparter, ikke "kundens egen platform" |
| 8.3 | Brug uden for egne platforme — inkl. indlejring, framing, hotlinking — og **enhver kommerciel brug fra tredjeparter** kræver Tjeks forudgående skriftlige godkendelse | Der findes en godkendelsesvej; den skal vælges aktivt |
| 8.4 | Kunden må ikke give tredjeparter adgang til API'er eller indhold, **ej heller lade tredjeparter systematisk hente eller genbruge indhold** via kundens app | Et dagligt job der fodrer flere husstande er præcis det forbudte mønster |
| 8.5 | Fair use: **8.000.000 API-kald pr. måned pr. land**; Tjek kan måle og suspendere ved misbrug | Selv med aftale er der et loft |
| 8.6 | Data må **ikke** bruges til at træne, udvikle eller forbedre AI-/ML-modeller, eller overlades til tredjeparter til det formål, uden skriftlig aftale | Copilot må ikke læse Tjek-indhold som grundlag for forslag |

Bemærk: endepunktet `api.etilbudsavis.dk/v2` svarer **200 uden nøgle** (verificeret: ét kald mod `/offers/search` returnerede en rigtig tilbudsvare). Det gør det ikke tilladt — vilkårene gælder kunder, og uden aftale er der ingen licens overhovedet. At "det teknisk virker" er ikke det samme som "det må bruges".

Tjek har desuden deres **egen officielle MCP** (`tjek.com/agents`), som forbinder Claude/ChatGPT til en Tjek-konto og de fire produkter Incito, Publications, Apps og Insights. Det er den sanktionerede AI-vej — men den er for forhandlere med Tjek-konto, ikke for en husstand der læser tilbudsaviser.

**Salling Group** ("Developer Program Terms of use and API License Agreement v1.0", hentet fra developer-portalen):

| Klausul | Ordlyd, forkortet | Konsekvens |
|---|---|---|
| 3.2 | Data må kun bruges til **at gøre data tilgængelige i udviklerens applikation**, og gengivelsen skal være "loyally reproduced and in the same manner as presented" | Vis tilbuddet som Salling viser det |
| 3.3 | Data må **ikke ændres eller videregives** uden forudgående skriftlig samtykke | En model der omskriver tilbudstekst er en ændring |
| 3.4 | Salling kan til enhver tid kræve at brugen ophører | Ingen afhængighed der ikke kan fjernes |
| 3.5 | Data skal slettes løbende og **senest 1 måned** efter formålet er ophørt | Cache med udløb, ikke et arkiv |
| 3.6 | Udviklersiden må ikke bruge persondata uden samtykke | Ingen kundeprofiler på Salling-data |
| 4.1–4.2 | Gratis indtil videre; Salling kan kræve betaling med 14 dages varsel | Pris i dag er 0 kr., ikke en garanti |
| Kvote | **100 kald pr. døgn** for Anti Food Waste og 100 for Product Suggestions | Pr. instans, ikke pr. husstand — cache er obligatorisk |

Der er **ingen AI/ML-klausul** hos Salling. Til gengæld er §3.3 hårdere i praksis: data må ikke ændres, så Sallings tilbudstekst må ikke sendes gennem en model der omskriver den. Beslutningen bliver derfor: **modellen arbejder på husstandens egne data** (opskrifter, prisbog, ugeplan), og tilbud vises ordret i UI'et. Copilot må gerne sige "der er tilbud på kylling i Netto til 39,00" hvis tallet kommer fra den lokale tabel og vises ved siden af — men den må ikke digte eller omformulere tilbudsteksten.

**Det betyder i praksis, for Gaffel:**

1. **Ingen avis-scraper i repoet.** Den var ellers den oplagte v1-funktion, og den er den ene ting der ville gøre projektet upublicerbart.
2. **Tre tilladte veje ind:** brugerens eget avis-foto/indtastning (egen dokumentation, eget brug), en JSON-import fra brugerens eget værktøj (røret er brugerens, ikke produktets), eller Tjeks skriftlige godkendelse hvis det skal bygges ind.
3. **TilbudsTrolden-MCP er din, ikke appens.** Den er MIT-licenseret, kører lokalt og henter fra Tjek — fin til dine egne agent-arbejdsgange, men den må ikke være familiens datakilde, og dens output må ikke genudgives som appens katalog.
4. **Salling-API'et er det eneste indbyggede kort** — fire kæder, 100 kald i døgnet, loyalt gengivet, slettet inden en måned.
5. **Prisbogen bliver den vigtigste kilde**, fordi den er husstandens egen data og ikke er underlagt nogen af de to aftaler.

### 7.9 Tre niveauer af brug — og hvad "uden indbygget tilbudskilde" betyder

**Niveau 1 — egen husstand, egen maskine. Dette er planen, og det er lav risiko.** Du kører Gaffel i Docker på din egen maskine, data bliver i din SQLite-fil, og TilbudsTrolden kører i din Hermes-profil som det personlige værktøj den er. Det er præcis den form der ikke er "produktet der driver røret" — appen er et værktøj ved siden af dit eget værktøj. Ingen aftale bliver brudt, fordi der ikke er nogen aftale at bryde, og der er intet der distribueres videre.

**Niveau 2 — familie og venner inviteret ind i din instans: gråzone.** Tjeks §8.4 peger på mønstret "lade tredjeparter systematisk hente eller genbruge indhold via kundens app". To husstande i din kælder er ikke distribution i nogen kommerciel forstand; tyve husstande begynder at ligne det. Den praktiske løsning er ikke at forbyde noget, men at vende røret: **hver husstand importerer sine egne tilbud**, så din instans ikke er den der henter Tjek-indhold på vegne af andre. Så er det deres eget værktøj, deres egen avis, deres egen import.

**Niveau 3 — offentligt repo og brug af fremmede: ikke tilladt uden aftale.** Derfor ingen Tjek-klient i repoet. Den dag Tjek siger ja skriftligt (§8.3 åbner for det), er det en adapter mere — ikke en omskrivning.

**"Uden indbygget tilbudskilde" betyder ikke "Gaffel uden tilbud".** Det betyder at containeren ikke selv går på `api.etilbudsavis.dk` efter et skema. Tilbuddene kommer stadig ind, bare ad en vej hvor det er brugerens eget værktøj der har hentet dem:

```
TilbudsTrolden (din Hermes) → JSON-fil → Gaffel import → inspirationsforslag, priser, ugeplan
```

**Importkontrakten** (én rute, samme tabel uanset kilde):

```jsonc
POST /api/offers/import
{
  "household_id": "…",
  "source": "user-tool",          // "user-tool" | "photo" | "manual" | senere "tjek"
  "fetched_at": "2026-11-25T07:00:00Z",
  "offers": [
    { "chain": "netto", "heading": "Kyllingebryst 500 g", "price": 39.0,
      "pre_price": null, "valid_from": "2026-11-24", "valid_to": "2026-11-30",
      "ean": "5701234567890", "unit": "kg" }
  ]
}
```

- Idempotent på `(chain, heading, valid_to)`, så en dobbeltimport ikke dublerer ugen.
- UI'et viser **"Importeret af husstanden · 25. nov 07:00"** ved siden af tilbuddene. Kilden er synlig, og appen påstår ikke at den har hentet noget selv.
- Kommer der en godkendt kilde senere, er det `source: "tjek"` i samme tabel — ingen ændring i UI eller ugeplan.

**Og AI-delen:** §8.6 handler om at *træne, udvikle eller forbedre* modeller — ikke om at sende data med i en prompt. Men det er kun uproblematisk hvis udbyderen ikke bruger prompten til forbedring. Derfor tre regler: brug udbydere med no-training-garanti (eller lokal Ollama), send kun de felter der er nødvendige (kæde, vare, pris — ikke hele avisen), og lad den deterministiske motor lave matchningen mens modellen skriver om *husstandens egne opskrifter*. Så holder BYOK-løftet og vilkårene samtidig.
