# gaffel

Dansk madplan-, tilbuds- og indkøbsapp til én husstand. Fire aftener om ugen, madplanen lagt ud fra ugens tilbudsaviser, indkøbsliste med "har hjemme"-lager, og kvitteringsafstemning hvor `Varer − Rabatter = SUM` skal stemme på øre.

**Status (gaffel@72cbb66, 2026-12-13):** Kodewelle 1 er afsluttet (stilladset ([#2](https://github.com/benneknudsen/gaffel/issues/2)), CI ([#9](https://github.com/benneknudsen/gaffel/issues/9)) og UI-issues ([#3](https://github.com/benneknudsen/gaffel/issues/3)–[#7](https://github.com/benneknudsen/gaffel/issues/7)) er merget), og datalaget er merget: SQLite via `better-sqlite3` + `drizzle-orm` med husstandsgrænse ([#21](https://github.com/benneknudsen/gaffel/issues/21)), import af browserdata ([#22](https://github.com/benneknudsen/gaffel/issues/22)), server-side `/setup` ([#23](https://github.com/benneknudsen/gaffel/issues/23)), egne opskrifter ([#24](https://github.com/benneknudsen/gaffel/issues/24)), tilbud med dokumenteret oprindelse ([#25](https://github.com/benneknudsen/gaffel/issues/25)) og isoleret migrationstest ([#44](https://github.com/benneknudsen/gaffel/issues/44)). Husstand, setup, opskrifter og tilbud læses/skrives server-side gennem `lib/db/` med migreringer i `db/migrations/`; ugevisningen kører fortsat på klientens `localStorage`-state, mens et valg af ret til en dag skrives server-side som en `week_items`-række. Priser, avislæsning og eksempel-bonen er simulerede og mærket som demo ([#20](https://github.com/benneknudsen/gaffel/issues/20)), og reelle boner er [#28](https://github.com/benneknudsen/gaffel/issues/28) (åbent). AI SDK og copiloten ([#29](https://github.com/benneknudsen/gaffel/issues/29)–[#31](https://github.com/benneknudsen/gaffel/issues/31)) og PWA ([#32](https://github.com/benneknudsen/gaffel/issues/32)) er ikke bygget, og `/inspiration` er ikke porteret (uden for v1, jf. [`docs/HANDOFF.md`](docs/HANDOFF.md)). Projektet er ikke v1, og intet er i produktion. Afgrænsningen og rækkefølgen for v1 står i [`docs/v1-afgraensning.md`](docs/v1-afgraensning.md) og [`docs/issues/00-RAEKKEFOELGE.md`](docs/issues/00-RAEKKEFOELGE.md).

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

Suiterne dækker: migreringer, husstandsisolation og drift mod `PRAGMA table_info` i `test/db.test.ts`; import af browserdata i `test/import.test.ts`; husstand og server-side setup i `test/setup.test.ts`; egne opskrifter med server-side lagring i `test/opskrifter.test.ts`; tilbud med dokumenteret oprindelse i `test/tilbud.test.ts`; mærkning af simulerede demo-data i `test/demo-marking.test.ts`; bonafstemning og kurvgrupper i `lib/gaffel-shopping.ts` (`test/shopping.test.ts`); og ren uge-/state-logik i `lib/gaffel-state.ts` (`test/state.test.ts`). CI kører `npm test` mellem typecheck og build. UI/E2E er et særskilt issue.

## Sådan er repoet skruet sammen

| Sti | Hvad det er | Må jeg redigere det? |
|---|---|---|
| `app/` | Next 16 App Router: sider, layout, `globals.css` | Ja |
| `lib/db/` | SQLite/Drizzle-datalag med husstandsgrænse: klient, skema, migreringer og husstandsafgrænsede læsninger/skrivninger | Ja |
| `db/migrations/` | SQL-migreringer for datalaget i `lib/db/` | Ja |
| `design/tokens.css` | De 63 farve-/typografi-/afstands-tokens fra prototypen + 5 afledte tekstfarver på tint. **Eneste farvekilde** | Ja, men kun her |
| `design/reference/` | Den frosne prototype (CSS, JS) — den visuelle sandhed | **Nej.** Opdateres med `./scripts/sync-design.sh` efter en godkendt designrunde |
| `docs/HANDOFF.md` | Kontrakten: ruter, stack, invarianter med målte tal, gates | Ja |
| `docs/kodefase-beslutninger.md` | Beslutningsloggen med begrundelser (§§0–1.17) | Ja |
| `docs/issues/` | Kodewelle 1 (afsluttet): skabelon, læseplan, rækkefølge og de enkelte issues | Ja |
| `docs/v1-afgraensning.md` | v1-beslutningerne og den faktiske issue-afhængighedsgraf | Ja |
| `.github/workflows/ci.yml` | `tsc` + `build` på hver PR og på `main` | Ja |

## Ruter

| Rute | Fil | Hvad |
|---|---|---|
| `/` | `app/page.tsx` | Ugeoverblik |
| `/uge/start` | `app/uge/start/page.tsx` | Ugestart |
| `/opskrift/[id]` | `app/opskrift/[id]/page.tsx` | Læsetilstand; `?kok=1` er kogetilstand |
| `/opskrifter` | `app/opskrifter/page.tsx` | Egne opskrifter |
| `/opskrifter/[id]` | `app/opskrifter/[id]/page.tsx` | Redigér egen opskrift; `ny` er ny |
| `/indkoeb` | `app/indkoeb/page.tsx` | Kurv og bonafstemning |
| `/tilbud` | `app/tilbud/page.tsx` | Tilbud |
| `/setup` | `app/setup/page.tsx` | Husstand og opsætning |
| `/import` | `app/import/page.tsx` | Import af browserdata |

Stacken er låst som mål i [`docs/HANDOFF.md`](docs/HANDOFF.md) §2: Next.js 16.4.6, React 19.3.1, TypeScript strict, `@ui-sdk/*` pinnet 0.1.0-beta.17, Lenis 1.1.14, håndskrevet CSS — **ingen Tailwind**. Next, React, ui-sdk, Lenis, `better-sqlite3` og `drizzle-orm` er installeret i dag, og SQLite/Drizzle-datalaget er i repoet i `lib/db/` med migreringer i `db/migrations/`. Kun PWA (Serwist) ([#32](https://github.com/benneknudsen/gaffel/issues/32)) og AI SDK ([#29](https://github.com/benneknudsen/gaffel/issues/29)–[#31](https://github.com/benneknudsen/gaffel/issues/31)) er v1-arbejde, der endnu ikke er i repoet, og `/inspiration` er ikke porteret og er uden for v1.

## Arbejdsgangen

Hvert issue har sin egen branch og går gennem fire led: coder → uafhængig QA → ren-clone-gate med CI → to uafhængige model-verdicts. Først derefter merges PR'en. `main` nås ikke ad andre veje.

## Licens

Ikke besluttet endnu.
