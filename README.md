# gaffel

Dansk madplan-, tilbuds- og indkøbsapp til én husstand. Fire aftener om ugen, madplanen lagt ud fra ugens tilbudsaviser, indkøbsliste med "har hjemme"-lager, og kvitteringsafstemning hvor `Varer − Rabatter = SUM` skal stemme på øre.

**Status: kodewelle 1 er i gang.** Stilladset ([#2](https://github.com/benneknudsen/gaffel/issues/2)) og CI ([#9](https://github.com/benneknudsen/gaffel/issues/9)) er merget; de fem skærme bygges i rækkefølgen i [`docs/issues/00-RAEKKEFOELGE.md`](docs/issues/00-RAEKKEFOELGE.md). Det næste er ugeoverblikket ([#3](https://github.com/benneknudsen/gaffel/issues/3)).

## Kom i gang

```bash
npm ci          # installerer fra package-lock.json — brug npm, ikke bun/yarn
npm run dev     # http://localhost:3000
```

Porten, som også kører i CI på hver PR:

```bash
npx tsc --noEmit && npm run build
```

E2E kommer først når flows er stabile ([`docs/kodefase-beslutninger.md`](docs/kodefase-beslutninger.md) §0); der er intet test-framework i denne welle.

## Sådan er repoet skruet sammen

| Sti | Hvad det er | Må jeg redigere det? |
|---|---|---|
| `app/` | Next 16 App Router: sider, layout, `globals.css` | Ja |
| `design/tokens.css` | De 63 farve-/typografi-/afstands-tokens fra prototypen + 5 afledte tekstfarver på tint. **Eneste farvekilde** | Ja, men kun her |
| `design/reference/` | Den frosne prototype (8 sider, CSS, JS) — den visuelle sandhed | **Nej.** Opdateres med `./scripts/sync-design.sh` efter en godkendt designrunde |
| `docs/HANDOFF.md` | Kontrakten: ruter, stack, invarianter med målte tal, gates | Ja |
| `docs/kodefase-beslutninger.md` | Beslutningsloggen med begrundelser (§§0–1.17) | Ja |
| `docs/issues/` | Welle 1: skabelon, læseplan, rækkefølge og det enkelte issue | Ja |
| `.github/workflows/ci.yml` | `tsc` + `build` på hver PR og på `main` | Ja |

Stacken er låst i [`docs/HANDOFF.md`](docs/HANDOFF.md) §2: Next.js 16.4.6, React 19.3.1, TypeScript strict, `@ui-sdk/*` pinnet 0.1.0-beta.17, Lenis 1.1.14, håndskrevet CSS — **ingen Tailwind**. Data (Drizzle/SQLite), PWA (Serwist) og AI SDK er v2-arbejde og er ikke i repoet endnu.

## Arbejdsgangen

Hvert issue har sin egen branch og går gennem fire led: coder → uafhængig QA → ren-clone-gate med CI → to uafhængige model-verdicts. Først derefter merges PR'en. `main` nås ikke ad andre veje.

## Licens

Ikke besluttet endnu.
