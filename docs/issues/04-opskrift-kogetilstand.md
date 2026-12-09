---
title: "feat(ui): portér kogetilstand med tidsbånd, trin og nedtælling til /opskrift/[id]?kok=1"
labels: ["type: feature", "area: ui", "wave: 1"]
branch: feat/opskrift-kogetilstand
depends_on: [3]
gate: "npx tsc --noEmit && npm run build"
---

## Kontekst

Kilde: `design/reference/opskrift.html` linje 857–1137 (kogetilstanden) plus tredjepartsmodulerne `assets/gaffel-timeline.js` (976 linjer API-eksponering, `mount`/`setStep` linje 942/976) og `assets/gaffel-plate.js`. Tidsbåndets design er låst i beslutninger §1.15: flad vandret tidslinje — 688×117 px ved 1280, 358×110 ved 390, 288×104 ved 320 — med fem segmenter hvis bredde følger trinnets varighed (63/118/196/137/63 viewBox-enheder), afsluttede segmenter fyldt i terrakotta, aktivt segment med markør, kommende dæmpede. 3D kodes først i v2 (§1.15 punkt 3), så welle 1 leverer den statiske SVG-gengivelse med samme segmentbredder — det er også reduced-motion-kravet: båndet er `aria-hidden`, trinnummer og navn står som tekst ved siden af (HANDOFF §3, §1.15). Kogetilstanden vises med `?dag=fre`, der har en fuld draft (§1.15 punkt 4).

## Omfang

- `?kok=1` på ruten fra issue 03: åbner fuldskærms-tilstanden (prototypens `openCook`, linje 1014–1024) og bevares som URL-tilstand; lukning (`closeCook`, linje 1026–1030) returnerer til samme rute uden `kok`.
- Overfladen `buildCook` (linje 867–890): tidsbånd, top-bar med luk og info, rettens navn, allergen-alert, trin-progress, scene og nav.
- Trin-rendering `paintStep` (linje 972–1007): trinnummer, titel, tekst, "Ret trinnet"-dialog (`openEdit`, linje 1066–1098), trinstatus med vejledende tid.
- Nedtællingen (linje 923–970): start/pause, "Tid!" ved nul, `aria-live`-annoncering af trinskift; redningstiden er vejledende ("Tiderne er vejledende" står i fladen, linje 886).
- Tidsbåndet som SVG-komponent med segmentbredder efter `steps[].timerSec`-andele, markør over det aktive trin; ingen canvas, ingen three.js i welle 1. API-kontrakten fra prototypen (`GaffelTimeline.mount(el, stepCount, { threeSrc })` → `setStep(i)`/`destroy()`) respekteres i komponentens grænseflade, så v2's 3D-mount kan sættes bag den samme grænseflade.
- Info-dialogen med ingrediensliste og fakta (linje 1035–1064).
- Navigation: forrige/næste-knapper, trin-segmenter, piletaster og Escape (linje 1126–1137), swipe ét trin pr. gestus (linje 1114–1124), mellemrumstast starter/pauser timeren når fokus ikke er i et felt.

## Uden for omfang

- Coach-knappen i kogetilstandens nav (linje 882: "Spørg coachen om trinnet") — AI-flade, ikke welle 1. Resten af nav-gruppen og top-baren er uændret.
- 3D-mount (`window.GaffelTimeline` med three.js) — v2 (§1.15 punkt 3). Statiske SVG-motiver overføres 1:1 fra `gaffel-timeline.js`' SVG-gren (`staticSvgMarkup`-mønstret).
- Production af de 42 tynde drafts — kogetilstand demonstreres med `?dag=fre` som har fuld draft (§1.15 punkt 4).

## Accept

- [ ] `/opskrift/r-<id>?dag=fre&kok=1` åbner kogetilstanden; URL-tilstanden er synlig og genindlæser kogetilstanden ved reload.
- [ ] Båndet måler 688×117 px ved 1280, 358×110 ved 390, 288×104 ved 320; segmentbredderne følger trinnenes varighed i forholdet 63/118/196/137/63 (±viewBox-skalering) og intet er skåret af (§1.15).
- [ ] Markøren står over det aktive segment; afsluttede segmenter er fyldte, kommende dæmpede; ingen farve i segmenterne uden for tokens.
- [ ] Nedtællingen går kontinuerligt ned over et trinskift (§1.12-målingen 15:00 → 14:57 → 14:55 er referencemønsteret) og "Tid!" annonceres via live region.
- [ ] ← →/Esc/mellemrum virker som i prototypen; Escape vender tilbage til læsetilstandens URL uden `kok`.
- [ ] Under `prefers-reduced-motion: reduce` er der 0 canvas-elementer og intet kører på timer; båndet er SVG med samme segmentbredder (§1.15-målingen).
- [ ] Trykflader mindst 44 px; 0 px vandret overløb ved 320, 390 og 1280 px.
- [ ] Ingen hex- eller rgb()-literaler i ny kode (HANDOFF §2-verifikationen gælder også her).

## Bevis

- Gate grøn i arbejdstræet.
- Browsermåling af båndet ved de tre bredder + segmentbredder, noteret i PR-beskrivelsen.
- Manuel tastaturgennemgang: piletaster, Escape, mellemrum — og en nedtælling over et trinskift.
- `grep` efter hex/rgb uden for `design/tokens.css` — 0 træffer.
