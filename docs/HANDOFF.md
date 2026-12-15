# Handoff: OpenDesign → kode

> **Status (gaffel@6223c7a, 2026-12-15) — dette dokument er reference og kontrakt, ikke en statusattest.**
> Det blander tre lag, som hermed er skilt ad:
>
> - **Historisk reference og kontrakt:** prototypen i `design/reference/`, den låste stack,
>   invarianterne med de målte tal og designreglerne. Gælder uændret som mål for porteringen.
> - **Faktisk implementeret status:** det, der ligger på `main` ved `gaffel@6223c7a`. Kodewelle 1
>   (#2–#7, #9) og v1-arbejdet (#19–#25) er merget: SQLite via Drizzle/better-sqlite3 med
>   migrationer og husstandsgrænse, browserimport, server-side `/setup`, egne opskrifter og
>   tilbud findes i repoet. `/`, `/opskrift/[id]` og `/indkoeb` kører fortsat på prototypens
>   demodata og lokal `localStorage`-state; `/uge/start` læser gemt setup og tilbud server-side,
>   mens resten af ugeflowet er #26. PWA og AI findes ikke.
> - **v1:** afgrænsning, sikkerhedsgrænser og issue-afhængigheder i
>   [`docs/v1-afgraensning.md`](v1-afgraensning.md) og
>   [`docs/issues/00-RAEKKEFOELGE.md`](issues/00-RAEKKEFOELGE.md). Åbne issues ved kontrollen:
>   #26–#35, #40 og #52; ingen af dem er implementeret endnu.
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

Status er kontrolleret mod `main` på `gaffel@6223c7a` 15. december 2026. Kodewelle 1 er afsluttet:
issues #2–#7 og #9 er merget (PR #8, #10, #13–#17). Datalaget fra v1 er også merget: SQLite via
`better-sqlite3` + `drizzle-orm` i `lib/db/` med migrationer i `db/migrations/` og `household_id`
som isolationsgrænse (#21), browserimport via `/import` (#22), server-side `/setup` (#23), egne
opskrifter via `/opskrifter` og `/opskrifter/[id]` (#24) samt tilbud via `/tilbud` (#25).
Testgrundlaget er #19, mærkning af simulerede data er #20, og isoleret migrationstest er #44.

Ugeoverblik (`/`), opskriftslæsning (`/opskrift/[id]`) og indkøb (`/indkoeb`) kører fortsat på
prototypens demodata: priserne er eksempelpriser, avislæsningen i `/uge/start` er simuleret,
bonen i `/indkoeb` er en eksempel-bon, og ugestaten ligger i browserens `localStorage`
(`lib/gaffel-state.ts`). At bruge de gemte retter og tilbud i plan og indkøb er #26 (åbent).
Intet af demodata må præsenteres som aktuelle data eller som v1.

| Rute | Prototype | Status gaffel@6223c7a, 15. december 2026 |
|---|---|---|
| `/` | `index.html` | Porteret (#3) |
| `/uge/start` | `ugestart.html` | Porteret (#7); læser gemt setup og tilbud server-side, mens selve ugeflowet er #26 |
| `/opskrift/[id]` | `opskrift.html` | Porteret i læse- og kogetilstand (#4, #5) |
| `/indkoeb` | `shopping.html` | Porteret med demodata og eksempel-bon (#6) |
| `/opskrifter` | `opskrifter.html` | Porteret (#24) |
| `/opskrifter/[id]` | — (ingen prototypefil) | Porteret (#24) |
| `/setup` | `setup.html` | Porteret (#23) |
| `/tilbud` | — (ingen prototypefil) | Porteret (#25) |
| `/import` | — (ingen prototypefil) | Porteret (#22) |
| `/copilot` | `copilot.html` | **Ikke porteret** — v1: #29–#31 (åbne) |
| `/inspiration` | `inspiration.html` | Kun prototype — uden for v1 |

Følgende findes ikke i repoet på `gaffel@6223c7a`: fælles allergenstatus (#27), manuel
bonindtastning og afstemning (#28), BYOK/AI/Copilot (#29–#31), PWA/offline (#32), backup/restore
og selvhost-drift (#33), parser-/OCR-undersøgelse (#34) og den samlede releasegennemgang (#35).
Fælles migrationsmotor mellem app og CLI er #40. `/copilot` er v1-arbejde i #29–#31;
`/inspiration` findes kun i prototypen og er uden for v1. De nævnte issues #26–#35 og #40 er åbne ved kontrollen med
`gh issue list -L 100`; #21–#25 er merget. Sporer til `docs/v1-afgraensning.md`.

## 1. Ruterne

Tabellen er kontrakten for porteringen. "Status" siger, om ruten faktisk findes på `main` i dag —
den siger ikke, at indholdet er v1. Ruterne med status "Porteret" har alle en `app/**/page.tsx`;
ruter uden prototypefil er tilføjet i v1-datalaget.

| Prototype | Next-route | Sidens h1 (målt i prototypen) | Status |
|---|---|---|---|
| `index.html` | `/` | *"Uge 46 venter på sine aviser. Fire aftener, én kurv, 198,35 kr."* (tilstandsbetinget) | Porteret (#3) |
| `ugestart.html` | `/uge/start` | "Ny uge, nye aviser." | Porteret (#7) |
| `opskrifter.html` | `/opskrifter` | "Find en ret." | Porteret (#24) |
| `opskrift.html` | `/opskrift/[id]` | rettens navn (renderes fra data) | Porteret (#4, #5) |
| — | `/opskrifter/[id]` | — (ingen prototype) | Porteret (#24) |
| `shopping.html` | `/indkoeb` | "Kurven, hylde for hylde." | Porteret (#6) |
| — | `/tilbud` | — (ingen prototype) | Porteret (#25) |
| `setup.html` | `/setup` | "Tredive sekunder, så er ugen din." | Porteret (#23) |
| — | `/import` | — (ingen prototype) | Porteret (#22) |
| `inspiration.html` | `/inspiration` | "Hvad har vi lyst til i aften?" | Kun prototype (uden for v1) |
| `copilot.html` | `/copilot` | "Intet at spørge om endnu." (tilstandsbetinget) | Ikke porteret (#29–#31, åbne) |

`opskrift.html` har to tilstande styret af query-parametre: `?dag=fre` vælger dagens ret, og
`?kok=1` er kogetilstanden med tidsbånd, trin og 3D. Begge skal bevares som URL-tilstand, ikke
som skjult klient-state. Kogetilstanden er porteret; 3D-fladen er ikke (se §9).

## 2. Stacken, låst

Dette er den låste **målsætning** for porteringen, ikke en liste over installerede pakker.
Faktisk installeret pr. 15. december 2026 (`gaffel@6223c7a`): `next` 16.4.6, `react`/`react-dom`
19.3.1, `@ui-sdk/core` og `@ui-sdk/react` 0.1.0-beta.17, `lenis` 1.1.14, `better-sqlite3` ^13.2.0
og `drizzle-orm` ^0.45.4 samt `vitest` 3.2.7 (dev). Serwist, Vercel AI SDK, `@number-flow/react`
og three.js er **ikke** installeret.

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
(`dag`, `state`, `kok`) og læser prototypens demodata fra `lib/gaffel-data.ts` og beslægtede
moduler. Ugestaten gemmes fortsat lokalt via `lib/gaffel-state.ts` (`localStorage`, husstandsscopet
og med memory-fallback), og ugeplanen, indkøbslisten og prototypens priser kører stadig på
demodata. `/uge/start` læser husstandens gemte setup og gyldige tilbud server-side og bruger dem i
ugestarten, men plan og indkøb er ikke koblet til de gemte retter og tilbud; det er #26 (åbent).

Server-side dataadgang findes gennem `lib/db/` (SQLite via Drizzle + `better-sqlite3`) med
versionsstyrede migrationer i `db/migrations/` (0001-init, 0002-offers, 0003-offer-tombstones) og
`household_id` som isolationsgrænse: husstand og setup (#23), import af browserdata via `/import`
(#22), egne opskrifter via `/opskrifter` og `/opskrifter/[id]` (#24) og tilbud med dokumenteret
oprindelse via `/tilbud` (#25). Når en ret vælges til en dag i `/opskrifter`, skrives det
server-side som en `week_items`-række; resten af ugeplanen og indkøbet er fortsat lokal state og
er #26 (åbent).

## 5. Tredjepart

`three.min.js` og `lenis.min.js` ligger i prototypen som UMD-builds. De skal **ikke** kopieres
ind i repoet, men installeres som npm-pakker: Lenis er 1.1.14 (verificeret i bundtets header) og
er installeret. three.js er et 2023-build hvis `REVISION` er minificeret — pinnet version skal
verificeres mod de to moduler ved install. three.js er ikke installeret, fordi 3D er uden for
v1. Se `design/reference/VENDORED.md`.

## 6. Gates

Porten er `npx tsc --noEmit && npm run build && npm test -- --run --reporter=dot` plus den
manuelle a11y-tjekliste i `kodefase-beslutninger.md` §1.9, noteret i PR-beskrivelsen. CI kører
`npx tsc --noEmit`, `npm test` og `npm run build` på hver PR og på `main`
(`.github/workflows/ci.yml`). Tests kører med Vitest (Node-miljø) via `npm test`; grundlaget fra
#19 findes i `test/`. UI/E2E er et særskilt issue.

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

- **`/copilot`:** `/copilot` findes ikke; linket fra den porterede ugeoversigt fører til en
  manglende rute, og Copilot er v1-arbejde i #29–#31 (åbne).
- **`/inspiration`:** findes kun som prototype i `design/reference/` og er uden for v1 (besluttet i
  #18); det er ikke en manglende port eller en v1-rute.
- **3D-mounts** (`GaffelPlate`/`GaffelTimeline` med three.js): beslutninger §1.15 punkt 3 sætter
  3D-koden uden for v1; de porterede skærme bruger de statiske SVG-fallbacks, der også dækker
  reduced motion.
- **Ugeflowet på tværs af gemte data:** SQLite/Drizzle, migrationer, `household_id`, browserimport
  (`/import`, #22), `/setup` (#23), egne opskrifter (`/opskrifter`, `/opskrifter/[id]`, #24) og
  tilbud (`/tilbud`, #25) findes i repoet. Ugestaten og indkøbet kører fortsat på klientens
  `localStorage`-model og demodata (§4); at bruge de gemte retter og tilbud i plan og indkøb er
  #26 (åbent). Fælles migrationsmotor mellem app og CLI er #40 (åbent).
- **Allergenstatus, bon og AI:** fælles allergenstatus er #27, rigtig bonindtastning/-afstemning
  er #28, og BYOK/generering/Copilot er #29–#31; alle er åbne. Prototypens simulerede avislæsning
  og eksempel-bon er ikke disse funktioner. Parser-/OCR-undersøgelse er #34 (åbent).
- **PWA/offline og drift:** #32 og #33 (åbne). Intet service worker, intet offline-flow og ingen
  backup/restore eller selvhost-drift findes i repoet. Den samlede releasegennemgang er #35
  (åbent).
- **`assets/qa/baseline/`** (den ældre prototype-baseline ved 320/390/1280) ligger i
  OpenDesign-projektet, ikke i repoet. Der er **ikke** kørt en ny baseline-måling mod de
  implementerede ruter i denne opgave. Når den køres, er referencen samme mål, samme ombrydninger
  og 0 px vandret overløb.
