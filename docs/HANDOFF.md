# Handoff: OpenDesign → kode

> **Status 12. december 2026 — dette dokument er reference og kontrakt, ikke en statusattest.**
> Det blander tre lag, som hermed er skilt ad:
>
> - **Historisk reference og kontrakt:** prototypen i `design/reference/`, den låste stack,
>   invarianterne med de målte tal og designreglerne. Gælder uændret som mål for porteringen.
> - **Faktisk implementeret status:** kun det, der ligger på `main` efter kodewelle 1. Fire ruter
>   er porteret, og de kører på prototypens demodata og `localStorage`. Der er ingen database,
>   PWA eller AI i repoet.
> - **v1:** afgrænsning, sikkerhedsgrænser og issue-afhængigheder i
>   [`docs/v1-afgraensning.md`](v1-afgraensning.md) og
>   [`docs/issues/00-RAEKKEFOELGE.md`](issues/00-RAEKKEFOELGE.md). Ingen af de nye v1-opgaver
>   #19–#35 er implementeret endnu; det portede UI fra welle 1 er prototypens demodata, ikke
>   v1-funktioner.
>
> Læs statusafsnittet nedenfor, før resten af dokumentet bruges som udsagn om, hvad der findes.

Prototypen i `design/reference/` er den **visuelle sandhed**. Kodefasen porterer hver skærm 1:1
til Next.js — ikke "inspireret af", ikke "forbedret undervejs". Alt der afviger
fra prototypen skal være en bevidst beslutning skrevet i `docs/kodefase-beslutninger.md`, ellers
er det en fejl. Det gælder også de skærme, der først kommer i v1.

Dette dokument er skrevet så en agent kan starte her uden at kende noget til den samtale
designet blev lavet i. Læserækkefølge:

1. `docs/HANDOFF.md` (denne fil) — kontrakten, ruterne, invarianterne og den faktiske status
2. `docs/v1-afgraensning.md` — v1-beslutningerne og de åbne GitHub-afhængigheder
3. `docs/kodefase-beslutninger.md` — begrundelserne, §§1.1–1.17, med de målte tal
4. `design/reference/` — selve prototypen (8 sider, 86 KB CSS, 119 KB app-JS, 74 KB 3D)

## Status: hvad der faktisk findes

Kodewelle 1 er afsluttet: issues #2–#7 og #9 er merget (PR #8, #10, #13–#17). Welle 1 leverede
skærme og et stillads — ikke v1-datalaget, PWA'en eller AI'en. Skærmene kører på prototypens
demodata: priserne er eksempelpriser, avislæsningen i `/uge/start` er simuleret, bonen i
`/indkoeb` er en eksempel-bon, og ugestaten ligger i browserens `localStorage`
(`lib/gaffel-state.ts`). Intet af det må præsenteres som aktuelle data eller som v1.

| Rute | Prototype | Status 12. december 2026 |
|---|---|---|
| `/` | `index.html` | Porteret (#3) |
| `/uge/start` | `ugestart.html` | Porteret (#7) |
| `/opskrift/[id]` | `opskrift.html` | Porteret i læse- og kogetilstand (#4, #5) |
| `/indkoeb` | `shopping.html` | Porteret med demodata og eksempel-bon (#6) |
| `/opskrifter` | `opskrifter.html` | **Ikke porteret** — linket findes, ruten gør ikke. v1: #24 |
| `/setup` | `setup.html` | **Ikke porteret** — linket findes, ruten gør ikke. v1: #23 |
| `/copilot` | `copilot.html` | **Ikke porteret** — v1: #29–#31 |
| `/inspiration` | `inspiration.html` | **Ikke porteret** og uden for v1 |

Følgende findes heller ikke i repoet, uanset hvad den låste stack nedenfor nævner: SQLite via
Drizzle/better-sqlite3, versionsstyrede migrationer, `household_id`-isolering, import af
browserdata, manuelle tilbud, fælles allergenstatus, rigtig bonindtastning, BYOK/Copilot,
PWA/offline, backup/restore og automatiske regressionstests. De er v1-opgaver i #19–#35 og
sporer til `docs/v1-afgraensning.md`.

## 1. Ruterne

Tabellen er kontrakten for porteringen. "Status" siger, om ruten faktisk findes på `main` i dag —
den siger ikke, at indholdet er v1.

| Prototype | Next-route | Sidens h1 (målt i prototypen) | Status |
|---|---|---|---|
| `index.html` | `/` | *"Uge 46 venter på sine aviser. Fire aftener, én kurv, 198,35 kr."* (tilstandsbetinget) | Porteret |
| `ugestart.html` | `/uge/start` | "Ny uge, nye aviser." | Porteret |
| `opskrifter.html` | `/opskrifter` | "Find en ret." | Ikke porteret |
| `opskrift.html` | `/opskrift/[id]` | rettens navn (renderes fra data) | Porteret |
| `shopping.html` | `/indkoeb` | "Kurven, hylde for hylde." | Porteret |
| `inspiration.html` | `/inspiration` | "Hvad har vi lyst til i aften?" | Ikke porteret (uden for v1) |
| `setup.html` | `/setup` | "Tredive sekunder, så er ugen din." | Ikke porteret |
| `copilot.html` | `/copilot` | "Intet at spørge om endnu." (tilstandsbetinget) | Ikke porteret |

`opskrift.html` har to tilstande styret af query-parametre: `?dag=fre` vælger dagens ret, og
`?kok=1` er kogetilstanden med tidsbånd, trin og 3D. Begge skal bevares som URL-tilstand, ikke
som skjult klient-state. Kogetilstanden er porteret; 3D-fladen er ikke (se §9).

## 2. Stacken, låst

Dette er den låste **målsætning** for porteringen, ikke en liste over installerede pakker.
Faktisk installeret pr. 12. december 2026: `next` 16.4.6, `react`/`react-dom` 19.3.1,
`@ui-sdk/core` og `@ui-sdk/react` 0.1.0-beta.17 samt `lenis` 1.1.14. Drizzle, better-sqlite3,
Serwist, Vercel AI SDK, `@number-flow/react` og three.js er **ikke** installeret.

Next.js 16.4.6 · React 19.3.1 · TypeScript strict · SQLite via Drizzle + better-sqlite3 ·
PWA via Serwist · Vercel AI SDK 7 (BYOK) · `@ui-sdk/react` + `@ui-sdk/core` 0.1.0-beta.17
(behaviors frem for komponenter, pinnet — sider importerer aldrig `@ui-sdk/*` direkte) ·
`@number-flow/react` til levende priser · ingen Tailwind.

`design/tokens.css` er den **eneste** farvekilde. Prototypen har 63 custom properties i `:root`
(`design/reference/assets/gaffel.css` linje 1–70): ti farver (`--chalk`, `--paper`, `--ink`,
`--ink-2`, `--terra`, `--clay`, `--sage`, `--ochre`, `--ochre-ink`, `--blue`), fem tints, en
afstandsskala `--s1…--s10` (4 til 128 px), fire radius, tre fonte (Instrument Serif, Schibsted
Grotesk, IBM Plex Mono), seks bevægelses-curves og ni varigheder. Ingen hex-kode uden for
`tokens.css` — 0 hex-literaler i `assets/gaffel-plate.js` og `assets/gaffel-timeline.js` er
verificeret, og det krav gælder også koden.

## 3. Invarianter med tal — de må ikke glide

Invarianterne gælder for de porterede skærme og er mål for resten af porteringen.

- **Trykflader er mindst 44 px.** Proteinchips blev hævet fra 36 til 44 px fordi 36 er under
  WCAG/Apples anbefaling (§1.13).
- **Illustrationen følger retten, ikke pladsen.** `artFor(name)` → `ART_RULES` (ti regler,
  prioriteret: `rulle` før `kød`, `fiskefrikadel` før `kød`) → `MOTIFS` (elleve motiver) →
  fallback `tallerken`. Skifter retten navn, skifter illustrationen i samme rendering (§1.17).
- **Ingen ansigter i illustrationerne.** Stregtegninger, `viewBox="0 0 120 120"`,
  `stroke-width: 1.6`, rundede hjørner, motivet fyldende ca. 84×84 px (§1.17).
- **Ugebrættets rætter flugter:** titel x=221 ved 1280 px, illustration 168×168 px, samme
  knapgeometri på hver række — styret af grid, ikke af `flex-wrap` (§1.16).
- **3D-fladerne:** `window.GaffelTimeline.mount(el, stepCount, { threeSrc })` →
  `setStep(i)` / `destroy()`, og `window.GaffelPlate` med `mountPlate` / `unmountPlate`.
  Båndet måler 688×117 px ved 1280, 358×110 ved 390, 288×104 ved 320. Segmentbredderne følger
  trinnenes varighed, og afspilleren står over det aktive segment (§1.15). 3D er **ikke**
  porteret og er uden for v1; de statiske SVG-flader bruges i stedet.
- **Reduced motion er en del af leverancen.** Hver 3D-flade skal have en statisk SVG-fallback
  med samme motiv og samme proportioner; en rettelse uden fallback er ikke færdig (§1.15).
- **Enhver handling over 400 ms viser aktivitet.**
- **Sproget er dansk, du-form, i al UI-tekst.**

## 4. Data (prototype-reference)

Dette beskriver prototypen og de demodata, der blev porteret i welle 1 — **ikke**
produktionsdata. Prototypebeskrivelsen og den faktiske implementering er skilt ad nedenfor.

**Prototypen** har 48 opskrifter med stabile id'er (`r-kartoffelsuppe`, `r-kyllingesalat`,
`r-forarsruller`, …) og fire pladser (`DISHES`) med fire valgmuligheder hver i `opts`, en pris pr.
butik og en `kid`-note pr. valg. Rækkefølgen i `DISHES` er pladsrækkefølgen, ikke ugedage. Rutens
URL-tilstand er `dag` (vælger dagens ret), `state` (tvinger en demo-tilstand) og `kok=1`
(kogetilstand). `done` og `protein` er **ikke** query-parametre: `protein` er et datafelt på
opskriften, og `done` er et internt loader-callback i klientkoden. Priserne er eksempelpriser og må
ikke vises som aktuelle.

**Den porterede implementering** læser de samme tre parametre i `app/opskrift/[id]/page.tsx`
(`dag`, `state`, `kok`) og læser data fra `lib/gaffel-data.ts` og beslægtede moduler. Klient-tilstand
gemmes via `lib/gaffel-state.ts` (`localStorage`, med memory-fallback). Der er ingen server-side
dataadgang, ingen database og ingen husstandsgrænse. Rigtig SQLite, migration og `household_id` er
#21; import af browserdata er #22.

## 5. Tredjepart

`three.min.js` og `lenis.min.js` ligger i prototypen som UMD-builds. De skal **ikke** kopieres
ind i repoet, men installeres som npm-pakker: Lenis er 1.1.14 (verificeret i bundtets header) og
er installeret. three.js er et 2023-build hvis `REVISION` er minificeret — pinnet version skal
verificeres mod de to moduler ved install. three.js er ikke installeret, fordi 3D er uden for
v1. Se `design/reference/VENDORED.md`.

## 6. Gates

Porten er `npx tsc --noEmit && npm run build` plus den manuelle a11y-tjekliste i
`kodefase-beslutninger.md` §1.9, noteret i PR-beskrivelsen. Det er den port, CI kører på hver PR
og på `main` (`.github/workflows/ci.yml`). **Intet test-framework i første iteration** (§0):
Playwright kommer først når flows er stabile. E2E hedder derfor ikke noget endnu — det er ikke en
glemt gate. Automatiske regressionstests er første v1-opgave (#19) og findes ikke i dag.

Definition of done pr. issue: porten kørt og grøn i den faktiske arbejdstræ, ikke citeret fra en
tidligere kørsel. En grøn port er en kodegate — ikke en produktaccept af v1.

## 7. Regler for repoet

Offentligt repo. Aldrig secrets, persondata eller EA-assets i commits. Alle commits med
GitHub-noreply-identiteten. Feature-branch pr. issue, grøn gate, derefter merge — aldrig direkte
til `main` uden eksplicit besked. Env-ændringer lander både i `.env.local` og i Vercel.

## 8. Ændringsprotokol

**Designændring:** alt design går gennem OpenDesign (`start_run`), aldrig håndredigeret i
`design/reference/`. Efter en godkendt run køres `./scripts/sync-design.sh`, og diffen i
`design/reference/` er kvitteringen for hvad der blev ændret.

**Kode:** alt kode går gennem `/oc-issue` med brief fra `~/.hermes/templates/oc-issue-brief-template.md`,
uafhængig QA på en anden model end coderen, og HermaGuard på diffs der rører auth, penge,
migrationer eller er over 300 linjer.

## 9. Hvad der ikke er porteret endnu

- **`/opskrifter`, `/setup` og `/copilot`:** ruterne findes ikke; links til dem fra de porterede
  skærme fører til en manglende rute. `/setup` er #23, `/opskrifter` er #24, Copilot er #29–#31.
  `/inspiration` er ikke porteret og er uden for v1.
- **3D-mounts** (`GaffelPlate`/`GaffelTimeline` med three.js): beslutninger §1.15 punkt 3 sætter
  3D-koden uden for v1; de porterede skærme bruger de statiske SVG-fallbacks, der også dækker
  reduced motion.
- **Datalaget** (Drizzle/SQLite, migrationer, `household_id`): uge-state og data er i dag typede
  klient-moduler svarende til prototypens `localStorage`-model (§4). Rigtigt lag er #21–#22.
- **Tilbud, allergenstatus, bon og AI:** manuel tilbudsindtastning/-import er #25, fælles
  allergenstatus er #27, rigtig bonindtastning/-afstemning er #28, BYOK/generering/Copilot er
  #29–#31. Prototypens simulerede avislæsning og eksempel-bon er ikke disse funktioner.
- **PWA/offline og drift:** #32 og #33. Intet service worker, intet offline-flow og ingen
  backup/restore findes i repoet.
- **`assets/qa/baseline/`** (29 skærme ved 320/390/1280) ligger i OpenDesign-projektet, ikke i
  repoet. Fire skærme er porteret, men der er **ikke** kørt en ny baseline-måling mod dem i denne
  opgave. Når den køres, er referencen samme mål, samme ombrydninger og 0 px vandret overløb.
