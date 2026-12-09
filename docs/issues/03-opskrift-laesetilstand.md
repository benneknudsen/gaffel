---
title: "feat(ui): portér opskriftssiden i læsetilstand til /opskrift/[id]"
labels: ["type: feature", "area: ui", "wave: 1"]
branch: feat/opskrift-laesetilstand
depends_on: [2]
gate: "npx tsc --noEmit && npm run build"
---

## Kontekst

Kilde: `design/reference/opskrift.html` linje 1–855 (læsetilstanden; kogetilstanden er issue 04). Rute: `/opskrift/[id]` med rettens navn som h1 renderet fra data, og `?dag=` / `?kok=` bevaret som URL-tilstand, ikke skjult klient-state (HANDOFF §1). Draft-modellen og dens kontrakt `{ servings, ingredients[{n,q,u,key}], steps[{t,d,timerSec}], tips[], allergens[], removed[] }` er besluttet i kodefase-beslutninger §1.12; kun seks retter har fuld eksempel-draft, de øvrige 42 får `synthesizeDraft`-stubbet — det er stativet, ikke færdigt indhold, og er en dataopgave uden for welle 1 (§1.15 punkt 4). Allergener håndhæves efter generering af `applyAllergenFilter` (`gaffel.js` linje 2066, §1.12 regel 1).

## Omfang

- `app/opskrift/[id]/page.tsx`: `[id]` er opskriftens stabile id (`r-kartoffelsuppe` osv., HANDOFF §4); `?dag=` vælger ugepladsen og `?state=` tvinger demo-tilstand — begge bevares i URL ved al navigation (`opskrift.html` linje 28–34).
- Portering af:
  - Hero med tilbage-link, dag/uge-linje, titel og metalinje (`opskrift.html` linje 127–135).
  - Provenance-linjen "Skrevet … · ud fra din kurv og N tilbud" i `.rec__prov`, til stede i både klar og skeleton-tilstand (linje 139–146, §1.12 regel 3: en genereret opskrift uden synligt ophav er en påstand).
  - Portions-stepperen 44×44 med grænser 1–8 og linjen "Skrevet til N personer · vises til M" (linje 148–164).
  - Ingredienslisten med mængdeskalering, status-ikoner og "Byt"-dialog med alternativer, prisdelta og fritekst (linje 166–193 og 330–378) — dialog via ui-sdk-popup-wrapper i `components/ui/` (§1.2 regel 1, §1.6).
  - Allergen-notits "Fjernet: … — mælk er husstandens allergen" (linje 195–202), børneboks (204–207), pris-side med total, pris pr. portion og handlingsrække (254–264), sticky dock med total + "Start madlavning" (266–269; knappen linker til `?kok=1` — selve kogetilstanden er issue 04, så den skal pege på samme rute og blot medbevare URL-tilstand).
  - Tom-dag-tilstanden (linje 271–281).
  - Tilstandene `idle`, `generating` (skeleton med bevaret layout), `ready`, `failed` (med "Vis kun varelisten") og `noai` (vareliste uden AI) — render-logik linje 283–309, tilstandsvalg linje 55–59; "Skriv opskriften"/"Skriv en ny version" kører skrive-flowet med loader (linje 840–855, `G.loader` i `gaffel.js` linje 1067): enhver handling over 400 ms viser aktivitet (HANDOFF §3).
- Pris-genberegning ved byt rører kun den ene linje og totalen (linje 311–317); skala af mængder ved portionsændring genbruger data-modulmetoderne fra issue 02.

## Uden for omfang

- Coach-panelet og alle "Spørg coachen"-knapper (linje 380–810 samt knappen i `rec__acts` linje 213) — coachen er AI-flade og er ikke welle 1.
- Kogetilstanden `?kok=1` (issue 04) — `goCook`-navigationen (linje 862–865) lægges i 04.
- Ægte model-generering: "Skriv opskriften" reproducerer prototypens simulerede forløb med loader og statisk draft; AI SDK er ikke welle 1.
- De 42 tynde drafts opgraderes ikke — de porteres som de er.

## Accept

- [ ] `/opskrift/r-foraarsruller?dag=tir` svarer 200 og har rettens navn som h1; `?kok=1` og `?state=…` genkendes og skifter ikke tilstand uden i URL.
- [ ] Alle fem tilstande (`idle`, `generating`, `ready`, `failed`, `noai`) renderes uden `undefined`/`NaN` i teksten (målt samme måde som §1.12).
- [ ] Portionsstepperen er 44×44 px, skalerer mængder og totalpris, og pris pr. portion er uændret (§1.12 måling).
- [ ] "Byt" åbner dialog med prisdelta, ændrer kun én linje, og Escape lukker med fokus tilbage på "Byt"-knappen (§1.9 punkt 4).
- [ ] Allergen-kontrollen fjerner ingrediensen og viser fjernet-notitsen (§1.12: ved `Mælk` fjernes fløde og grana padano i eksempel-draften).
- [ ] Skeleton-tilstanden har samme layout-højde som klar-tilstand (linje 133–146 ghost-mekanikken).
- [ ] Trykflader mindst 44 px; 0 px vandret overløb ved 320, 390, 768 og 1280 px; reduced motion giver statisk gengivelse.
- [ ] Ingen hex-farve uden for `design/tokens.css`.

## Bevis

- Gate grøn i arbejdstræet.
- Manuel gennegang af de fem tilstande i browseren med `?state=`-parametre — screenshot pr. tilstand i PR-beskrivelsen.
- a11y-tjeklisten (§1.9) for Byt-dialogen.
- Overløbsmåling ved de fire bredder.
