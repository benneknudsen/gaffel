# gaffel

Dansk madplan-, tilbuds- og indkøbsapp til én husstand. Fire aftener om ugen, madplan lagt ud fra ugens tilbudsaviser, indkøbsliste med "har hjemme"-lager, og kvitteringsafstemning hvor `Varer − Rabatter = SUM` skal stemme på øre.

**Status: designet er færdigt, koden er ikke startet.** Prototypen ligger i [`design/reference/`](design/reference/) som den visuelle sandhed, og kodefasen porterer den 1:1. Repoet indeholder indtil videre beslutningsgrundlaget, prototypen og issues for kodewelle 1.

## Læs først

- [`docs/HANDOFF.md`](docs/HANDOFF.md) — kontrakten mellem design og kode: ruter, stack, invarianter med målte tal, gates og regler.
- [`docs/kodefase-beslutninger.md`](docs/kodefase-beslutninger.md) — stack, UI-lag, CSS-arkitektur, AI-integration, kvitteringsparser og de valg der blev truffet fra, med begrundelser og målte tal.
- [`design/reference/`](design/reference/) — prototypen (8 sider, én CSS, tre JS-moduler). Opdateres med `./scripts/sync-design.sh` efter hver godkendt designrunde; håndrediger den ikke.

## Planlagt stack

| Lag | Valg |
|---|---|
| App | Next.js 16 (App Router, Turbopack), React 19, TypeScript strict |
| UI-adfærd | [`@ui-sdk/core`](https://ui-sdk.dev) — behaviors frem for komponenter (pinnet beta) |
| Styling | Håndskrevet CSS + `design/tokens.css` som eneste farvekilde + CSS Modules |
| Data | Lokal SQLite via Drizzle + `better-sqlite3`; PWA-cache via Serwist |
| AI | Vercel AI SDK 7, multi-provider BYOK, læseværktøjer mod lokal database |

## Licens

Ikke besluttet endnu.
