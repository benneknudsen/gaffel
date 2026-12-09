---
title: "feat(ui): portér kurven hylde for hylde og kvitteringsafstemningen til /indkoeb"
labels: ["type: feature", "area: ui", "wave: 1"]
branch: feat/indkoeb-kurv-bon
depends_on: [2]
gate: "npx tsc --noEmit && npm run build"
---

## Kontekst

Kilde: `design/reference/shopping.html` (322 linjer) med data fra `gaffel.js`: `ITEMS` (linje 65), `DEPTS` (81), `PANTRY` (82), `STORES` (20) og kurv-state. Kontrakten: HANDOFF §1 (rute `/indkoeb`, h1 "Kurven, hylde for hylde."), §3 (trykflader, handlinger over 400 ms viser aktivitet). Bonens mål er målt og låst i beslutninger §1.11 punkt 1 (rabatlinjer og aritmetiklinje) og §1.13 (bonen peger på ugen med ét link, intet pr. linje). Bon-aritmetikken er den deterministiske gate, beslutninger §2.8: `Varer − Rabatter = SUM` skal stemme på øre, ellers vises afvigelsen.

## Omfang

- `app/indkoeb/page.tsx` med de tre tilstande:
  - Ikke-startet uge: `emptyweek`-sektionen med CTA til `/uge/start` (`shopping.html` linje 28–32).
  - Indkøbslisten: kurv-header med "N af M varer", sum og progress-bar (linje 37–46); varegrupper pr. hylde-afdeling (`DEPTS`) eller pr. butik ved `kombi`-valg (`groups()`-logikken linje 116–121); varerækker med pris pr. butik, "Bruges til ret NN"-mærker og Avistilbud/Prisbog-chips (linje 124–139); af-og-til-kryds opdaterer sum og tæller (linje 163–176, 186–192).
  - Tilføj/fjern egen vare pr. afdeling med validering og toast (linje 145–148, 177–185, 201–211), "Har hjemme"-pantry-sektionen med de seks varer der tælles udenom (linje 157–159, `PANTRY`).
- Kvitteringsafstemningen:
  - Tom-tilstand med dropzone (klik + drag/drop, JPG/PNG/PDF) og "Brug eksempel-bon fra Lidl" (linje 58–68).
  - Simuleret scanning med preview og status (linje 70–99, `start`-funktionen linje 262–293). En uploadet fil vises men aflæses ikke — prototypens egen begrænsning står i fladen (linje 97).
  - Eksempel-bonnen: 14 linjer bygget fra `ITEMS` + fem Diverse-linjer med `DISCOUNTS` (linje 225–239); aritmetiklinjen **Varer 259,00 kr − rabatter 12,00 kr (3 linjer) = 247,00 kr** i klartekst over listen (linje 254–257); tre rabatlinjer med listepris, mærke og nettosum; fordelsbjælke Madplan/Diverse med procent (linje 77–84, 244–253).
  - Fordeling pr. linje via Madplan/Diverse-segmentknapper (linje 300–306); skift af en linje flytter beløbet, rabatterne urørte (§1.11).
  - Total-feltet med validering og afstemningschip: "Sum valideret · 247,00 kr" eller "Afvigelse X kr" (linje 244–261, 307–315).
  - Ét link "Se ugens retter" i `receipt__meta` tilbage til ugeoverblikket — ingen per-linje opskriftslinks (§1.13).

## Uden for omfang

- Ægte bon-læsning/OCR og kæde-parsere (beslutninger §2.8 hører til datawelle).
- Bon-billeder sendes ingen steder: alt forbliver klient-side i welle 1.
- Prisbogs-funktioner og kvitteringshistorik (findes ikke i prototypen).

## Accept

- [ ] `/indkoeb` svarer 200; h1 "Kurven, hylde for hylde."; tom-uge-tilstand vises når ugen ikke er startet.
- [ ] Bonen: præcis tre rabatlinjer med underlinje, 52 px højde på almindelige linjer og 66 px på de rabatterede, og segmentknapper og priskolonne har samme vertikale midte (delta 0 px) — målt som i §1.11.
- [ ] Aritmetiklinjen viser `Varer 259,00 kr − rabatter 12,00 kr (3 linjer) = 247,00 kr`; Madplan 176,45 + Diverse 70,55 = 247,00; flyttes en linje mellem Madplan og Diverse, flytter beløbet korrekt og rabatterne er urørte (§1.11).
- [ ] Total-felt: korrekt sum → grøn "Sum valideret"-chip; forkert sum → "Afvigelse"-chip med beløb; ugyldigt input → fejlbesked og `aria-invalid` (linje 307–313).
- [ ] Kryds af/til i listen opdaterer "N af M", sum og bar uden fuld genindlæsning; butiksskift (lidl/rema/kombi) genberegner priser og omgrupperer ved kombi.
- [ ] Trykflader mindst 44 px (herunder afkrydsningsrækker og "Fjern"); 0 px vandret overløb ved 320, 390 og 1280 px; reduced motion: scanningen viser resultat uden animeret scan-linje.
- [ ] Ingen hex-farve uden for `design/tokens.css`.

## Bevis

- Gate grøn i arbejdstræet.
- Browsermåling af bonens linjehøjder og midte-delta; aritmetik-tjek ved linjeflytning, noteret i PR-beskrivelsen.
- Manuel gennemgang: upload af en vilkårlig billedfil viser preview men ændrer ikke data; eksempel-bon kører fuldt flow.
- Overløbsmåling ved de tre bredder.
