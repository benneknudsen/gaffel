# Kodewelle 1 — rækkefølge

Fem skærme, ét stillads-issue, i den rækkefølge de deler layout og data. Hvert issue kan køre
porten grøn alene; `depends_on` udtrykker hvad der skal være merget, før issuet kan ses færdigt.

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

## Status

| Issue | GitHub | Tilstand |
|---|---|---|
| `01-scaffold.md` | #2 | ✅ merget i PR [#8](https://github.com/benneknudsen/gaffel/pull/8) (`a9f03ec`) |
| `07-ci.md` | #9 | ✅ merget i PR [#10](https://github.com/benneknudsen/gaffel/pull/10) (`0a75be2`) |
| `02-index-ugeoverblik.md` | #3 | ⏳ næste |
| `03`–`06` | #4–#7 | ⏳ venter på #3 |

## Holdt ude af welle 1 — med vilje

- **3D-mounts** (`GaffelPlate`/`GaffelTimeline` med three.js): beslutninger §1.15 punkt 3 sætter
  3D-koden i v2; welle 1 bruger de statiske SVG-fallbacks, der også dækker reduced motion.
- **Coach-panelet og "Spørg coachen"-knapper** (opskrift og kogetilstand): AI-flade; kun den
  simulerede skrive-loader i læsetilstand porteres, for den er prototype-adfærd uden model.
- **`inspiration.html`, `setup.html`, `copilot.html`, `opskrifter.html`**: ikke med i kodewelle 1
  efter opgaven. Sider der linker dertil (`/setup`, `/opskrifter`, `/copilot`), renderer linkene
  som i prototypen — ruterne får indhold i en senere welle.
- **Datalaget** (Drizzle/SQLite), **PWA** (Serwist) og **AI SDK**: uge-state og data porteres i
  welle 1 som typede klient-moduler svarende til prototypens localStorage-model (HANDOFF §4);
  det rigtige lag erstatter dem uden UI-ændring.
- **De 42 tynde drafts**: porteres som de er; §1.15 punkt 4 gør dem til en dataopgave uden for
  welle 1. Kogetilstanden vises med `?dag=fre`, der har fuld draft.

## Gate — afgjort

HANDOFF §6 lovede `npm test -- --run`, men beslutninger §0 siger eksplicit: *intet nyt
test-framework i første iteration*, og porten er `next build` + `tsc --noEmit` + manuel
a11y-tjekliste (§1.9). Det var HANDOFF der var forkert, ikke beslutningen.

Porten for alle seks issues er derfor:

```
npx tsc --noEmit && npm run build
```

plus den manuelle a11y-tjekliste fra §1.9, noteret i PR-beskrivelsen. Playwright tilføjes først
når flows er stabile (§0, §1.9).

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

`07-ci.md` blev tilføjet mens welle 1 kørte: `gh pr checks` svarede `no checks reported`, så tredje port (auto-merge) kunne ikke hvile på GitHub. Workflowet er nu på `main`, og PR'er får checks fra første push.
