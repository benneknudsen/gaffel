# Kodewelle 1 — rækkefølge

Fem skærme, ét stillads-issue, i den rækkefølge de deler layout og data. Hvert issue kan køre
porten grøn alene; `depends_on` udtrykker hvad der skal være merget, før issuet kan ses færdigt.

Filen har to formål: den dokumenterer **historikken** for kodewelle 1 (rækkefølge, PR'er og hvad
der blev holdt ude) og den registrerer de **faktiske v1-afhængigheder** (#19–#35). Afsnittene er
mærket, så historik ikke læses som en v1-plan eller omvendt.

| Nr. → GitHub | Issue | Prototype-fil | depends_on | Synligt for brugeren når det er merget |
|---|---|---|---|---|
| 01 → #2 | Stillads: Next 16.4.6, tokens, globals, ruter (`01-scaffold.md`) | `assets/gaffel.css` (`:root` linje 26 ff.) | — | Fire tomme ruter med rigtige fonte, tokens og skip-link — intet indhold endnu |
| 02 → #3 | Ugeoverblik (`02-index-ugeoverblik.md`) | `index.html` | 01 | Forsiden med hero, fire ret-rætter med illustrationer, priser pr. butik, lås/skift/Se ret og tom-uge-tilstand |
| 03 → #4 | Opskrift, læsetilstand (`03-opskrift-laesetilstand.md`) | `opskrift.html` linje 1–855 | 02 | En valgt ret kan åbnes: provenance, portioner, ingredienser med byt-dialog, pris og fem tilstande |
| 04 → #5 | Opskrift, kogetilstand (`04-opskrift-kogetilstand.md`) | `opskrift.html` linje 857–1137, `assets/gaffel-timeline.js`, `assets/gaffel-plate.js` | 03 | `?kok=1` giver trin, tidsbånd (SVG), nedtælling, swipe og tastaturnavigation |
| 05 → #6 | Indkøb & kvittering (`05-indkoeb-kurv-bon.md`) | `shopping.html` | 02 | Kurven hylde for hylde med afkrydsning, egne varer, pantry og den afstemte eksempel-bon |
| 06 → #7 | Ugestart (`06-ugestart.md`) | `ugestart.html` | 05 | Fire trin: uge og aftener, butikker, simuleret avis-læsning, forslag — og "Lås ugen" der slutter på `/indkoeb` |

Rækkefølgen begrundet: 01 gør 02 mulig (stack låst, tokens, CSS-lag); 02 etablerer data-modulerne
(`DISHES`, opskriftsbank, uge-state, priser) som 03–06 genbruger; 03 før 04 fordi kogetilstanden
bygger på samme rute og draft-model; 05 før 06 fordi ugestartens "Lås ugen" navigerer til `/indkoeb`.

## Status — første bølge afsluttet (12. december 2026)

| Issue | GitHub | Tilstand |
|---|---|---|
| `01-scaffold.md` | #2 | ✅ merget i PR [#8](https://github.com/benneknudsen/gaffel/pull/8) (`a9f03ec`) |
| `02-index-ugeoverblik.md` | #3 | ✅ merget i PR [#13](https://github.com/benneknudsen/gaffel/pull/13) (`f7d7ee4`) |
| `03-opskrift-laesetilstand.md` | #4 | ✅ merget i PR [#14](https://github.com/benneknudsen/gaffel/pull/14) (`5d3f5e5`) |
| `04-opskrift-kogetilstand.md` | #5 | ✅ merget i PR [#15](https://github.com/benneknudsen/gaffel/pull/15) (`a783898`) |
| `05-indkoeb-kurv-bon.md` | #6 | ✅ merget i PR [#16](https://github.com/benneknudsen/gaffel/pull/16) (`5d325ea`) |
| `06-ugestart.md` | #7 | ✅ merget i PR [#17](https://github.com/benneknudsen/gaffel/pull/17) (`1a652c3`) |
| `07-ci.md` | #9 | ✅ merget i PR [#10](https://github.com/benneknudsen/gaffel/pull/10) (`0a75be2`) |

Dermed er alle issues i kodewelle 1 lukket. Welle 1 leverede det porterede UI-stillads og fire
ruter (`/`, `/uge/start`, `/opskrift/[id]`, `/indkoeb`) med prototypens demodata, simuleret
avislæsning, eksempelpriser og eksempel-bon samt ugestate i `localStorage`. Welle 1 leverede
**ikke** de nye v1-opgaver #19–#35: der er ingen database, husstandsgrænse, import af browserdata,
manuelle tilbud, fælles allergenstatus, rigtig bonindtastning, AI, PWA/offline eller
backup/restore. `/setup`, `/opskrifter`, `/copilot` og `/inspiration` er ikke porteret.

## v1 — næste bølge og faktiske afhængigheder

Kilde: issue-beskrivelserne læst 12. december 2026. Alle nedenstående er åbne, og ingen af de nye
v1-opgaver #19–#35 er implementeret. Beslutningerne bag står i
[`docs/v1-afgraensning.md`](../v1-afgraensning.md).

| Issue | Titel | Afhænger af |
|---|---|---|
| [#19](https://github.com/benneknudsen/gaffel/issues/19) | `chore(test)`: etablér automatiske regressionstests for v1 | #18 |
| [#20](https://github.com/benneknudsen/gaffel/issues/20) | `fix(ui)`: adskil demo, reelle priser og simuleret avislæsning | #19 |
| [#21](https://github.com/benneknudsen/gaffel/issues/21) | `feat(data)`: lokal SQLite, husstandsgrænse og sikker første migration | #19 |
| [#22](https://github.com/benneknudsen/gaffel/issues/22) | `feat(data)`: importér eksisterende browserstate uden datatab | #21 |
| [#23](https://github.com/benneknudsen/gaffel/issues/23) | `feat(ui)`: opret husstand med /setup uden prototype-defaults | #21, #20 |
| [#24](https://github.com/benneknudsen/gaffel/issues/24) | `feat(opskrifter)`: opret og vælg egne fulde opskrifter uden AI | #23 |
| [#25](https://github.com/benneknudsen/gaffel/issues/25) | `feat(tilbud)`: indtast og importér tilbud med dokumenteret oprindelse | #23, #20 |
| [#26](https://github.com/benneknudsen/gaffel/issues/26) | `feat(uge)`: brug gemte retter og tilbud i plan og indkøb | #24, #25 |
| [#27](https://github.com/benneknudsen/gaffel/issues/27) | `feat(sikkerhed)`: håndhæv fælles allergenstatus på tværs af opskrifter | #24, #26 |
| [#28](https://github.com/benneknudsen/gaffel/issues/28) | `feat(bon)`: indtast og afstem reelle kvitteringer manuelt | #26, #19 |
| [#29](https://github.com/benneknudsen/gaffel/issues/29) | `feat(ai)`: sikker server-side BYOK og fravalg af AI | #21, #27 |
| [#30](https://github.com/benneknudsen/gaffel/issues/30) | `feat(ai)`: generér validerede opskriftsudkast med samtykke | #29, #27, #25 |
| [#31](https://github.com/benneknudsen/gaffel/issues/31) | `feat(ai)`: Copilot med læseværktøjer og brugerbekræftede forslag | #30, #26 |
| [#32](https://github.com/benneknudsen/gaffel/issues/32) | `feat(pwa)`: indkøbsliste fungerer offline med sikker synkronisering | #26 |
| [#33](https://github.com/benneknudsen/gaffel/issues/33) | `chore(drift)`: selvhost med persistent data og testet restore | #21, #26 |
| [#34](https://github.com/benneknudsen/gaffel/issues/34) | `research(bon)`: mål parser og OCR på anonymiserede kvitteringer | #28 |
| [#35](https://github.com/benneknudsen/gaffel/issues/35) | `test(v1)`: verificér samlet brugerforløb, sikkerhed og releasegate | #22, #23, #26, #27, #28, #31, #32, #33, #34 |

#19 er første v1-opgave og afventer, at dokumentationsissuet #18 merges. De efterfølgende
v1-issues måles mod deres angivne afhængigheder ovenfor; ingen v1-funktion regnes som leveret,
før dens issue er merget med grøn gate.

## Holdt ude af welle 1 — med vilje

Disse punkter blev holdt ude af welle 1. De er historik om welle 1, ikke en v1-plan i sig selv;
hvor de hører til, står i parentesen.

- **3D-mounts** (`GaffelPlate`/`GaffelTimeline` med three.js): beslutninger §1.15 punkt 3 satte
  3D-koden uden for welle 1; de porterede skærme bruger de statiske SVG-fallbacks, der også
  dækker reduced motion. 3D er også uden for v1.
- **Coach-panelet og "Spørg coachen"-knapper** (opskrift og kogetilstand): AI-flade; kun den
  simulerede skrive-loader i læsetilstand blev porteret, for den er prototype-adfærd uden model.
  Rigtig AI/Copilot er #29–#31.
- **`inspiration.html`, `setup.html`, `copilot.html`, `opskrifter.html`**: ikke med i kodewelle 1.
  Sider der linker dertil (`/setup`, `/opskrifter`, `/copilot`), renderer linkene som i prototypen
  — ruterne findes stadig ikke. `/setup` er #23, `/opskrifter` er #24, Copilot er #29–#31;
  `/inspiration` er uden for v1.
- **Datalaget** (Drizzle/SQLite), **PWA** (Serwist) og **AI SDK**: uge-state og data blev porteret
  som typede klient-moduler svarende til prototypens localStorage-model (HANDOFF §4). Det rigtige
  lag er #21–#22, PWA er #32, AI er #29–#31. De er v1, ikke "v2", som README tidligere skrev.
- **De 42 tynde drafts**: blev porteret som de er. §1.15 punkt 4 gør dem til en dataopgave uden
  for welle 1; v1 kræver egne fulde opskrifter (#24), og en syntetisk draft må ikke præsenteres
  som en færdig opskrift.

## Gate — afgjort

HANDOFF §6 lovede `npm test -- --run`, men beslutninger §0 siger eksplicit: *intet nyt
test-framework i første iteration*, og porten er `next build` + `tsc --noEmit` + manuel
a11y-tjekliste (§1.9). Det var HANDOFF der var forkert, ikke beslutningen.

Porten for alle seks issues er derfor:

```
npx tsc --noEmit && npm run build
```

plus den manuelle a11y-tjekliste fra §1.9, noteret i PR-beskrivelsen. Playwright tilføjes først
når flows er stabile (§0, §1.9). Det er den samme port, som CI kører i dag. Automatiske
regressionstests findes ikke i dag; de etableres i #19, og den samlede releasegate er #35. En
grøn kodegate er ikke en produktaccept af v1.

## GitHub-numre

PR #1 (handoff-bundtet) optog nummer 1, så issue-filerne `01`–`06` blev GitHub **#2–#7**:

| Fil | GitHub | Afhænger af |
|---|---|---|
| `01-scaffold.md` | [#2](https://github.com/benneknudsen/gaffel/issues/2) | intet |
| `02-index-ugeoverblik.md` | [#3](https://github.com/benneknudsen/gaffel/issues/3) | #2 |
| `03-opskrift-laesetilstand.md` | [#4](https://github.com/benneknudsen/gaffel/issues/4) | #3 |
| `04-opskrift-kogetilstand.md` | [#5](https://github.com/benneknudsen/gaffel/issues/5) | #4 |
| `05-indkoeb-kurv-bon.md` | [#6](https://github.com/benneknudsen/gaffel/issues/6) | #3 |
| `06-ugestart.md` | [#7](https://github.com/benneknudsen/gaffel/issues/7) | #6 |

`depends_on` i front-matter bruger filnumrene (1–6), GitHub-kolonnen bruger issue-numrene.

## Welle 1 — tillæg

| Fil | GitHub | Formål | Gate |
|---|---|---|---|
| `07-ci.md` | #9 | GitHub Actions: `tsc` + `build` på hver PR og på `main` | `npx tsc --noEmit && npm run build` |

`07-ci.md` blev tilføjet mens welle 1 kørte: `gh pr checks` svarede `no checks reported`, så
tredje port (auto-merge) kunne ikke hvile på GitHub. Workflowet er nu på `main`, og PR'er får
checks fra første push.
