# Handoff: OpenDesign → kode

Prototypen i `design/reference/` er den **visuelle sandhed**. Kodefasen porterer den 1:1 til
Next.js — ikke "inspireret af", ikke "forbedret undervejs". Alt der afviger fra prototypen skal
være en bevidst beslutning skrevet i `docs/kodefase-beslutninger.md`, ellers er det en fejl.

Dette dokument er skrevet så en agent kan starte her uden at kende noget til den samtale
designet blev lavet i. Læserækkefølge:

1. `docs/HANDOFF.md` (denne fil) — kontrakten, ruterne, invarianterne
2. `docs/kodefase-beslutninger.md` — begrundelserne, §§1.1–1.17, med de målte tal
3. `design/reference/` — selve prototypen (8 sider, 86 KB CSS, 119 KB app-JS, 74 KB 3D)

## 1. Ruterne

| Prototype | Next-route | Sidens h1 (målt i prototypen) |
|---|---|---|
| `index.html` | `/` | *"Uge 46 venter på sine aviser. Fire aftener, én kurv, 198,35 kr."* (tilstandsbetinget) |
| `ugestart.html` | `/uge/start` | "Ny uge, nye aviser." |
| `opskrifter.html` | `/opskrifter` | "Find en ret." |
| `opskrift.html` | `/opskrift/[id]` | rettens navn (renderes fra data) |
| `shopping.html` | `/indkoeb` | "Kurven, hylde for hylde." |
| `inspiration.html` | `/inspiration` | "Hvad har vi lyst til i aften?" |
| `setup.html` | `/setup` | "Tredive sekunder, så er ugen din." |
| `copilot.html` | `/copilot` | "Intet at spørge om endnu." (tilstandsbetinget) |

`opskrift.html` har to tilstande styret af query-parametre: `?dag=fre` vælger dagens ret, og
`?kok=1` er kogetilstanden med tidsbånd, trin og 3D. Begge skal bevares som URL-tilstand, ikke
som skjult klient-state.

## 2. Stacken, låst

Next.js 16.4.6 · React 19.3.1 · TypeScript strict · SQLite via Drizzle + better-sqlite3 ·
PWA via Serwist · Vercel AI SDK 7 (BYOK) · `@ui-sdk/react` + `@ui-sdk/core` 0.1.0-beta.17
(behaviors frem for komponenter, pinnet — sider importerer aldrig `@ui-sdk/*` direkte) ·
`@number-flow/react` til levende priser · ingen Tailwind.

`design/tokens.css` er den **eneste** farvekilde. Prototypen har 63 custom properties i `:root`
(`design/reference/assets/gaffel.css` linje 1–70): ti farver (`--chalk`, `--paper`, `--ink`,
`--ink-2`, `--terra`, `--clay`, `--sage`, `--ochre`, `--ochre-ink`, `--blue`), fem tints, en
afstandsskala `--s1…--s10` (4 til 128 px), fire radius, tre fonte (Instrument Serif, Schibsted
Grotesk, IBM Plex Mono), seks bevægelses-curves og ni varigheder. Ingen hex-kode uden for
`tokens.css` — 0 hex-literaler i `assets/gaffel-plate.js` og `assets/gaffel-timeline.js` er
verificeret, og det krav gælder også koden.

## 3. Invarianter med tal — de må ikke glide

- **Trykflader er mindst 44 px.** Proteinchips blev hævet fra 36 til 44 px fordi 36 er under
  WCAG/Apples anbefaling (§1.13).
- **Illustrationen følger retten, ikke pladsen.** `artFor(name)` → `ART_RULES` (ti regler,
  prioriteret: `rulle` før `kød`, `fiskefrikadel` før `kød`) → `MOTIFS` (elleve motiver) →
  fallback `tallerken`. Skifter retten navn, skifter illustrationen i samme rendering (§1.17).
- **Ingen ansigter i illustrationerne.** Stregtegninger, `viewBox="0 0 120 120"`,
  `stroke-width: 1.6`, rundede hjørner, motivet fyldende ca. 84×84 px (§1.17).
- **Ugebrættets rætter flugter:** titel x=221 ved 1280 px, illustration 168×168 px, samme
  knapgeometri på hver række — styret af grid, ikke af `flex-wrap` (§1.16).
- **3D-fladerne:** `window.GaffelTimeline.mount(el, stepCount, { threeSrc })` →
  `setStep(i)` / `destroy()`, og `window.GaffelPlate` med `mountPlate` / `unmountPlate`.
  Båndet måler 688×117 px ved 1280, 358×110 ved 390, 288×104 ved 320. Segmentbredderne følger
  trinnenes varighed, og afspilleren står over det aktive segment (§1.15).
- **Reduced motion er en del af leverancen.** Hver 3D-flade skal have en statisk SVG-fallback
  med samme motiv og samme proportioner; en rettelse uden fallback er ikke færdig (§1.15).
- **Enhver handling over 400 ms viser aktivitet.**
- **Sproget er dansk, du-form, i al UI-tekst.**

## 4. Data

Prototypen har 48 opskrifter med stabile id'er (`r-kartoffelsuppe`, `r-kyllingesalat`,
`r-forarsruller`, …) og fire pladser (`DISHES`) med fire valgmuligheder hver i `opts`, en pris pr.
butik og en `kid`-note pr. valg. Rækkefølgen i `DISHES` er pladsrækkefølgen, ikke ugedage.
Klient-tilstand bæres af query-parametrene `dag`, `kok`, `done`, `protein`, `state`.

## 5. Tredjepart

`three.min.js` og `lenis.min.js` ligger i prototypen som UMD-builds. De skal **ikke** kopieres
ind i repoet, men installeres som npm-pakker: Lenis er 1.1.14 (verificeret i bundtets header),
three.js er et 2023-build hvis `REVISION` er minificeret — pinnet version skal verificeres mod de
to moduler ved install. Se `design/reference/VENDORED.md`.

## 6. Gates

Porten er `npx tsc --noEmit && npm run build` plus den manuelle a11y-tjekliste i
`kodefase-beslutninger.md` §1.9, noteret i PR-beskrivelsen. **Intet test-framework i første
iteration** (§0): Playwright kommer først når flows er stabile. E2E hedder derfor ikke noget
endnu — det er ikke en glemt gate.

Definition of done pr. issue: porten kørt og grøn i den faktiske arbejdstræ, ikke citeret fra en
tidligere kørsel.

## 7. Regler for repoet

Offentligt repo. Aldrig secrets, persondata eller EA-assets i commits. Alle commits med
GitHub-noreply-identiteten. Feature-branch pr. issue, grøn gate, derefter merge — aldrig direkte
til `main` uden eksplicit besked. Env-ændringer lander både i `.env.local` og i Vercel.

## 8. Ændringsprotokol

**Designændring:** alt design går gennem OpenDesign (`start_run`), aldrig håndredigeret i
`design/reference/`. Efter en godkendt run køres `./scripts/sync-design.sh`, og diffen i
`design/reference/` er kvitteringen for hvad der blev ændret.

**Kode:** alt kode går gennem `/oc-issue` med brief fra `~/.hermes/templates/oc-issue-brief-template.md`,
uafhængig QA på en anden model end coderen, og HermaGuard på diffs der rører auth, penge,
migrationer eller er over 300 linjer.

## 9. Hvad der ikke er porteret endnu

`assets/qa/baseline/` (29 skærme ved 320/390/1280) ligger i OpenDesign-projektet, ikke i repoet.
Den skal bruges som visuel reference når den første skærm er porteret: samme mål, samme
ombrydninger, 0 px vandret overløb.
