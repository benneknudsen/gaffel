---
title: "feat(ui): portér ugestart med fire trin, aviser og antal aftener til /uge/start"
labels: ["type: feature", "area: ui", "wave: 1"]
branch: feat/ugestart
depends_on: [5]
gate: "npx tsc --noEmit && npm run build"
---

## Kontekst

Kilde: `design/reference/ugestart.html` (448 linjer) med data fra `gaffel.js`: `WEEK_NOS` (linje 37), `FLYERS` (26), `DAYS`, uge-state med `weekStatus`/`days`/`stores`/`offers` (`gaffel.js` 161–233, `startWeek` 640, `lockWeek` 625). Kontrakt: HANDOFF §1 (rute `/uge/start`, h1 "Ny uge, nye aviser."), §3 (trykflader ≥ 44 px; handlinger over 400 ms viser aktivitet). Copy-reglen fra beslutninger §1.11 punkt 4 gælder her også: gaffel *bruger de tilbud, du har hentet ind*, og linjen hedder "læser avis …". Afhængighed af issue 05: "Lås ugen og lav indkøbsliste" slutter med navigation til `/indkoeb`, så den ruten skal eksistere, før dette issue er færdigt at se.

## Omfang

- `app/uge/start/page.tsx` med trin-flowet (`ugestart.html` linje 34–137):
  - Trin 01 "Ugen": ugevælger ‹ › med ugenummer og -status, låst-uge-fejlbesked (linje 41–49), aften-valg 3–7 dage med `aria-pressed` chips og valideringsfejl (linje 51–55, 171–185), husstandslinje med "ret"-link (linje 57–63). Siden åbner på den næste uge der ikke er startet (linje 151–155).
  - Trin 02 "Butikker & aviser": butiks-checkboxe med avis-status pr. butik ("Live nu · læst N tilbud" / "venter til …" / "ingen avis denne uge", linje 188–199), postnummerfelt med validering (linje 208–216 — prototypen tillader kun 8600; portér beskedteksterne), "Husk disse butikker"-kryds og mononote-linjen om egne tilbud (linje 84–85).
  - Trin 03 "Læs aviser": statusliste pr. butik ("hentes / læser avis … / N tilbud / datoer") der viser fremdrift, ikke en spinner (linje 218–259), resume-linje "N butikker læst · M tilbud · K varer matcher din husstand" (linje 229–235), og "Foreslå ugens retter" aktiveres først når læsningen er færdig (linje 98, 252). Simuleringen kører prototypens tempo; under reduced motion springes ventetiderne over (linje 254).
  - Trin 04 "Forslag": fire forslag med "Behold"/"Skift"/"Skriv din egen ret", alternativlister med prisdelta, balance-linje, gen-forslagsknapper og estimat-linje (linje 262–302, 110–118); dag-note når valget ikke er man/tir/tor/fre (linje 300). Her bliver ugen til kladde — intet låses uden brugerens "Lås ugen" (linje 369–370).
  - "Lås ugen og lav indkøbsliste": låser ugen, viser "Uge N er klar"-kvittering og to-trins loader ("Låser ugen", "Regner kurven"), og navigerer til `/indkoeb` (linje 404–422).
- Trin-accordion med opsummeringer pr. trin, progress-bar og `inert` på ikke-aktive kroppe (linje 353–375). Aften-chips og butiksvalg er valg-flader og følger ui-sdk-reglen (beslutninger §1.2 regel 1, `createSelection` med en/flere valg, §1.6) via den wrapper issue 02 etablerede.

## Uden for omfang

- Ægte avis-hentning — alle data er husstandens egne/importerede i prototypens ånd (§7.8/7.9); trin 03 er og forbliver en simuleret statusliste i welle 1.
- `/setup`-siden (linket "ret" peger på ruten; siden er ikke welle 1).
- `/opskrifter`-søgning ("Søg i retter"-linket peger på ruten uden indhold i denne welle).

## Accept

- [ ] `/uge/start` svarer 200; h1 "Ny uge, nye aviser."; siden åbner på næste ikke-startede uge (linje 151–155).
- [ ] Færre end tre aftener → fejlbesked og fokus på første chip; ingen live butik → "Vælg mindst én butik…"; postnummer uden fire cifre → feltfejl med `aria-invalid`; udlåst uge → låst-beskeden og trin 01 kan ikke gå videre (linje 338–352).
- [ ] "Foreslå ugens retter" er disabled indtil avis-læsningen er færdig, og resume-linjen viser læste butikker, tilbud og match (linje 229–235).
- [ ] Forslagstitler er links til `/opskrift/[id]?dag=<key>` med aria-label der nævner dag og ret (§1.13-målingen).
- [ ] "Lås ugen" ændrer ugen fra kladde til låst i state, viser loader med to trin (over 400 ms = synlig aktivitet) og ender på `/indkoeb`.
- [ ] Trin 03's liste viser fremdrift pr. butik og springer ventetider over under reduced motion; ingen handling venter uden synlig aktivitet.
- [ ] Trykflader mindst 44 px; 0 px vandret overløb ved 320, 390 og 1280 px; ingen hex uden for `design/tokens.css`.

## Bevis

- Gate grøn i arbejdstræet.
- Manuel gennemgang af alle fire trin inkl. hver valideringsfejl, noteret i PR-beskrivelsen.
- a11y-tjekliste (§1.9) for aften-chips og butiksvalg.
- Overløbsmåling ved de tre bredder.
