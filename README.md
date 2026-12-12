# gaffel

Dansk madplan-, tilbuds- og indkøbsapp til én husstand. Fire aftener om ugen, madplanen lagt ud fra ugens tilbudsaviser, indkøbsliste med "har hjemme"-lager, og kvitteringsafstemning hvor `Varer − Rabatter = SUM` skal stemme på øre.

**Status: første kodewelle er afsluttet (12. december 2026).** Stilladset ([#2](https://github.com/benneknudsen/gaffel/issues/2)), CI ([#9](https://github.com/benneknudsen/gaffel/issues/9)) og de fem UI-issues ([#3](https://github.com/benneknudsen/gaffel/issues/3)–[#7](https://github.com/benneknudsen/gaffel/issues/7)) er merget. Skærmene kører på prototypens demodata: priser, avislæsning og eksempel-bonen er simulerede, ugestaten ligger i `localStorage`, og der er endnu ingen database, PWA eller AI. Det er derfor ikke v1. Afgrænsningen og rækkefølgen for v1 står i [`docs/v1-afgraensning.md`](docs/v1-afgraensning.md) og [`docs/issues/00-RAEKKEFOELGE.md`](docs/issues/00-RAEKKEFOELGE.md).

## Kom i gang

```bash
npm ci          # installerer fra package-lock.json — brug npm, ikke bun/yarn
npm run dev     # http://localhost:3000
```

Porten, som også kører i CI på hver PR:

```bash
npx tsc --noEmit && npm run build
```

Automatiske regressionstests kører med Vitest — se afsnittet Tests nedenfor.

## Tests

```bash
npm test                                # hele suiten, ikke-interaktivt (Vitest, Node-miljø)
npx vitest run test/shopping.test.ts    # én fil ad gangen
```

Suiterne dækker den eksisterende domænelogik med syntetiske fixtures: bonafstemning og kurvgrupper i `lib/gaffel-shopping.ts` (`test/shopping.test.ts`) og ren uge-/state-logik i `lib/gaffel-state.ts` (`test/state.test.ts`). CI kører `npm test` mellem typecheck og build. UI/E2E er et særskilt issue.

## Sådan er repoet skruet sammen

| Sti | Hvad det er | Må jeg redigere det? |
|---|---|---|
| `app/` | Next 16 App Router: sider, layout, `globals.css` | Ja |
| `design/tokens.css` | De 63 farve-/typografi-/afstands-tokens fra prototypen + 5 afledte tekstfarver på tint. **Eneste farvekilde** | Ja, men kun her |
| `design/reference/` | Den frosne prototype (8 sider, CSS, JS) — den visuelle sandhed | **Nej.** Opdateres med `./scripts/sync-design.sh` efter en godkendt designrunde |
| `docs/HANDOFF.md` | Kontrakten: ruter, stack, invarianter med målte tal, gates | Ja |
| `docs/kodefase-beslutninger.md` | Beslutningsloggen med begrundelser (§§0–1.17) | Ja |
| `docs/issues/` | Kodewelle 1 (afsluttet): skabelon, læseplan, rækkefølge og de enkelte issues | Ja |
| `docs/v1-afgraensning.md` | v1-beslutningerne og den faktiske issue-afhængighedsgraf | Ja |
| `.github/workflows/ci.yml` | `tsc` + `build` på hver PR og på `main` | Ja |

Stacken er låst som mål i [`docs/HANDOFF.md`](docs/HANDOFF.md) §2: Next.js 16.4.6, React 19.3.1, TypeScript strict, `@ui-sdk/*` pinnet 0.1.0-beta.17, Lenis 1.1.14, håndskrevet CSS — **ingen Tailwind**. Kun Next, React, ui-sdk og Lenis er installeret i dag. Data (Drizzle/SQLite), PWA (Serwist) og AI SDK er v1-arbejde ([#21](https://github.com/benneknudsen/gaffel/issues/21)–[#22](https://github.com/benneknudsen/gaffel/issues/22), [#32](https://github.com/benneknudsen/gaffel/issues/32), [#29](https://github.com/benneknudsen/gaffel/issues/29)–[#31](https://github.com/benneknudsen/gaffel/issues/31)) og er ikke i repoet endnu.

## Arbejdsgangen

Hvert issue har sin egen branch og går gennem fire led: coder → uafhængig QA → ren-clone-gate med CI → to uafhængige model-verdicts. Først derefter merges PR'en. `main` nås ikke ad andre veje.

## Licens

Ikke besluttet endnu.
