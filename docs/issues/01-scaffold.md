---
title: "feat(infra): stillads Next-app med tokens, globale styles og de fire ruter"
labels: ["type: feature", "area: infra", "wave: 1"]
branch: feat/scaffold
depends_on: []
gate: "npx tsc --noEmit && npm run build"
---

## Kontekst

Første issue i kodewelle 1. Uden dette kan intet skærm-issue bygges: stacken er låst i `docs/HANDOFF.md` §2 (Next.js 16.4.6, React 19.3.1, TypeScript strict, ingen Tailwind), CSS-arkitekturen er besluttet i `docs/kodefase-beslutninger.md` §0.1 og §1.4, og ui-sdk installeres pinnet fra start (§1.2–1.3). Prototypen i `design/reference/` er den visuelle sandhed (HANDOFF §0-læsbarhed: `index.html`, `assets/gaffel.css`, `assets/gaffel.js`). Tredjeparts-UMD-builds kopieres ikke ind — Lenis 1.1.14 installeres som npm-pakke (HANDOFF §5).

## Omfang

- `npx create-next-app` med Next 16.4.6, React 19.3.1, TypeScript strict, App Router — beslutninger §0 faste rammer.
- Ruter fra HANDOFF §1, som tomme server components uden indhold endnu: `/`, `/opskrift/[id]`, `/indkoeb`, `/uge/start`.
- `design/tokens.css`: de 63 custom properties fra prototypens `:root` (`design/reference/assets/gaffel.css` linje 26 og frem) udtrukket uændret — ti farver, fem tints, afstandsskalaen `--s1…--s10`, fire radius, tre fontfamilier, bevægelses-curves og varigheder (HANDOFF §2).
- `app/globals.css`: prototypens CSS porteret med `@layer ui-sdk, tokens, components;` forrest og `@import "@ui-sdk/core/web.css"` + tokens (beslutninger §1.4), så ui-sdk's base aldrig slår vores tokens.
- `@ui-sdk/core` + `@ui-sdk/react` installeret med `--save-exact` (beslutninger §1.3), plus `npx skills add vercel-labs/ui --skill ui-sdk` og AGENTS.md-noten fra §1.3.
- Lenis 1.1.14 som npm-afhængighed (HANDOFF §5, version verificeret i prototypens bundt-header).
- Rod-layout med skip-link og de tomme nav-/footer-mounts prototypens sider deler (`design/reference/index.html` linje 15–16), samt indlæsning af de tre fontfamilier med de vægte prototypen bruger (`index.html` linje 9: Instrument Serif, Schibsted Grotesk, IBM Plex Mono) — samme gengivelse, mekanismen (next/font eller link) er implementatorvalg.
- npm-scripts så porten fra `_TEMPLATE.md` kan køre: `check` (lint + format), `test`. Der findes ikke et test-framework-beslutningsgrundlag i materialet — se spørgsmålet i `00-RAEKKEFOELGE.md`.

## Uden for omfang

- `three`-pakken (3D kodes i v2, beslutninger §1.15 punkt 3).
- Serwist/PWA, Drizzle/SQLite, AI SDK — datalag og AI er ikke welle 1.
- Alt skærmindhold: ruterne er tomme, indhold kommer i issue 02–06.

## Accept

- [ ] Gate er grøn i arbejdstræet: alle tre kommandoer kører og passerer.
- [ ] `npx next build` er grøn (beslutninger §4 trin 4).
- [ ] Ingen hex- eller rgb()-literaler uden for `design/tokens.css` i ny kode (HANDOFF §2) — verificeret med grep, ikke øjemål.
- [ ] `design/tokens.css` har de 63 custom properties; navne og værdier matcher prototypens `:root` 1:1.
- [ ] Lag-rækkefølgen står som i beslutninger §1.4, og ui-sdk's base slår ikke tokens (mekanisk tjek: en token-afledt stil vinder over ui-sdk default i bygget output).
- [ ] De fire ruter svarer med 200 og renderer layout med skip-link og nav/footer-mounts.
- [ ] Alle commits bruger GitHub-noreply-identiteten (HANDOFF §7); intet secret, ingen persondata.

## Bevis

- `npx tsc --noEmit && npm run build` — grøn, kørt i arbejdstræet.
- `npx next build` — exit 0.
- `grep -REn "#[0-9a-fA-F]{3,8}|rgb\(" app components design --include="*.tsx" --include="*.ts" --include="*.css" | grep -v design/tokens.css` — 0 træffer.
- `curl -s -o /dev/null -w "%{http_code}" localhost:3000/` (og de tre andre ruter) — 200.
