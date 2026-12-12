# Gaffel v1 — afgrænsning og arbejdsrækkefølge

**Status:** Vedligeholdt kopi af beslutningerne i issue [#18](https://github.com/benneknudsen/gaffel/issues/18), 12. december 2026. Grundlag: `main` ved `1a652c35c906f1f535c60f6cb5ba316a753506da`, `docs/HANDOFF.md`, `docs/kodefase-beslutninger.md`, de afsluttede issues #2–#7 og #9. Dokumentet specificerer den næste produktbølge; det ændrer ikke designreferencen og giver ikke i sig selv tilladelse til at implementere. Igangsætning godkendes separat pr. issue.

> **Dette er et beslutningsgrundlag, ikke en attest.** Intet i dokumentet påstår, at v1 er færdig, testet eller godkendt. Første kodewelle leverede porterede prototypeskærme med demodata; den leverede ikke v1-datalaget, PWA'en eller AI-fladerne. Se `docs/issues/00-RAEKKEFOELGE.md` for den faktiske status pr. issue.

## Mål og færdigkriterium

Én husstand skal kunne køre Gaffel på egen maskine: indstille husstand, butikker og allergener; oprette eller vælge faktiske retter; manuelt tilføje tilbud; planlægge, låse og handle en uge; og indtaste og afstemme en rigtig kvittering. Data skal overleve genstart, kunne sikkerhedskopieres og gendannes, og indkøbslisten skal kunne bruges i butikken uden net efter forudgående indlæsning. Intet af dette må være afhængigt af en AI-nøgle. Copilot og genererede opskrifter er også en del af v1, men er eksplicitte tilvalg — ikke en forudsætning for det manuelle flow.

V1 er først færdig, når en ren installation og et samlet forløb er gennemført med egne, ikke-fiktive data, alle issue-gates er grønne på de faktiske commits, backup er gendannet, offline-indkøb er testet, og allergen-/AI-sikkerhedsgrænserne er verificeret. Ingen brugstest eller CI-status påstås her.

## Leverance

- **Opsætning:** `/setup` fra designreferencen, voksne/børn, butikker/postnummer, præferencer og strukturerede allergener; ingen navngiven demohusstand som produktionsdefault.
- **Data:** lokal SQLite via Drizzle/better-sqlite3, versionsstyrede migrationer, server-side dataadgang og `household_id` som isolationsgrænse. Migrering af eksisterende browserdata er eksplicit, sikker og kan afvises; ingen tavs overskrivning.
- **Madplan og opskrifter:** `/opskrifter`, egne fulde opskrifter og valg i uge; portionsskalering, indkøb og kogetilstand bruger faktiske data. Ingen generisk syntetisk draft præsenteres som en færdig opskrift. Tilstanden uden AI er funktionel via egne opskrifter, uden krav om en leveret opskriftsbank.
- **Tilbud:** manuel indtastning og JSON-import med kilde, butik, gyldighed og hentetid; tomme/udløbne/ukendte priser markeres tydeligt. Uge kan gennemføres uden tilbud. Ingen automatisk indbygget avis-hentning eller Tjek-klient.
- **AI:** BYOK og Copilot med server-side håndtering af hemmeligheder, eksplicit tilvalg, dokumenteret dataflow, skemavalidering og brugerens godkendelse af ændringer. Opskriftsgenerering har synligt ophav. Modellen får ikke skriveadgang og beregner ikke priser eller bon-afstemning.
- **Kvittering:** manuel indtastning og opdeling med deterministisk aritmetik i øre. En difference må aldrig vises som valideret. Parser og OCR indføres kun efter måling på anonymiserede rigtige boner; manuel vej er altid mulig.
- **PWA og drift:** installerbar skal, testet offline-indkøb og forståelig konflikt-/genforsøgsadfærd; container med persistent volume og dokumenteret backup/restore. Første installation eksponeres kun på loopback/lokalt og er ikke et offentligt multi-brugerprodukt.

## Sikkerheds- og datagrænser

Denne sektion er den autoritative grænse for allergener, priser, kilder og AI i v1.

- Allergener er sikkerhedskritiske. Ukendt eller ufuldstændig deklaration er **ukendt**, aldrig automatisk sikker; modelgenereret indhold kræver deterministisk kontrol og synlig brugerbekræftelse. Et simpelt navnefilter eller fjernelse af ingredienser alene kan ikke garantere allergisikkerhed; samme kontrol gælder generering, byt og redigering. Brugeren skal altid kontrollere faktiske varer og risiko for krydskontaminering.
- Prototype-data, simuleret læsning og eksempelpriser må ikke præsenteres som aktuelle eller faktiske. Gamle, manglende eller udløbne priser er tydelige, og ingen løsning må opfinde en pris.
- Tredjepartsdata må ikke sendes til en model, medmindre kildens **aktuelle** vilkår og den konkrete brug er dokumenteret som tilladt. Proveniens følger alle poster og modelværktøjer; ukendt/ikke godkendt proveniens blokeres som standard, også ved brugerimport. Sallings data og data med uklar Tjek-oprindelse holdes ude af modelkontekst. Samtykke er ikke i sig selv en tredjepartslicens. Dokumentets ældre vilkårsvurdering er ikke en aktuel juridisk godkendelse.
- API-nøgler og husstandsdata sendes ikke til repoet eller logges; hemmeligheder opbevares server-side og eksponeres ikke igen til klienten. Ingen bonbilleder eller -linjer sendes til model uden aktivt valg og dokumenteret tilladelse.
- Publicering på netværk/internet, gæster og flere husstande er **ikke godkendt** af at v1 er færdig: autentifikation, autorisation, HTTPS, CSRF/origin-beskyttelse, rate limits og isolationsreview er særskilte forudsætninger.

## Uden for v1

Offentlig hosting, selvregistrering og familie-invites; automatisk Tjek-integration eller scraping; automatisk import uden rettighedsvurdering; 3D-flader og agentbro; komplet prisbog, kvitteringshistorik og automatisk OCR for alle kæder; særskilt `/inspiration`-side (indtil en ny beslutning); obligatoriske betalte tjenester. Salling-integration er ikke en forudsætning for v1 og kræver særskilt beslutning og genlæsning af aktuelle vilkår.

## Arbejdsrækkefølge

1. Testgrundlag og prototype-/demoafmærkning.
2. Datamodel, migration og husstandsopsætning.
3. Manuelle opskrifter og plan-/indkøbsflow; manuel tilbudsindtastning og import.
4. Fælles allergensikkerhed og korrekt mærkning af usikre data.
5. BYOK-sikkerhed, AI-generering og Copilot som separate opgaver.
6. Manuel bonafstemning; måling af parser/OCR som selvstændig undersøgelse.
7. Offline-indkøb, selvhost/backup og samlet v1-accept.

Den præcise afhængighedsgraf og de målbare gates står i de tilhørende GitHub-issues. Tidligere dokumenters modstridende faseangivelser er historik, ikke en hævdelse af at deres funktioner allerede findes. README, `docs/HANDOFF.md` og `docs/issues/00-RAEKKEFOELGE.md` opdateres som en del af issue #18 — der kræves ikke et særskilt issue for den opdatering.

## GitHub-afhængigheder

Læst fra issue-beskrivelserne 12. december 2026. Alle #19–#35 er åbne, og ingen af de nye
v1-opgaver er implementeret endnu. `#19` afventer, at dette dokumentationsissue (#18) merges.

| Issue | Titel | Afhænger af |
|---|---|---|
| [#19](https://github.com/benneknudsen/gaffel/issues/19) | `chore(test)`: etablér automatiske regressionstests for v1 | #18 |
| [#20](https://github.com/benneknudsen/gaffel/issues/20) | `fix(ui)`: adskil demo, reelle priser og simuleret avislæsning | #19 |
| [#21](https://github.com/benneknudsen/gaffel/issues/21) | `feat(data)`: lokal SQLite, husstandsgrænse og sikker første migration | #19 |
| [#22](https://github.com/benneknudsen/gaffel/issues/22) | `feat(data)`: importér eksisterende browserstate uden datatab | #21 |
| [#23](https://github.com/benneknudsen/gaffel/issues/23) | `feat(ui)`: opret husstand med /setup uden prototype-defaults | #21, #20 |
| [#24](https://github.com/benneknudsen/gaffel/issues/24) | `feat(opskrifter)`: opret og vælg egne fulde opskrifter uden AI | #23 |
| [#25](https://github.com/benneknudsen/gaffel/issues/25) | `feat(tilbud)`: indtast og importér tilbud med dokumenteret oprindelse | #23, #20 |
| [#26](https://github.com/benneknudsen/gaffel/issues/26) | `feat(uge)`: brug gemte retter og tilbud i plan og indkøb | #24, #25 |
| [#27](https://github.com/benneknudsen/gaffel/issues/27) | `feat(sikkerhed)`: håndhæv fælles allergenstatus på tværs af opskrifter | #24, #26 |
| [#28](https://github.com/benneknudsen/gaffel/issues/28) | `feat(bon)`: indtast og afstem reelle kvitteringer manuelt | #26, #19 |
| [#29](https://github.com/benneknudsen/gaffel/issues/29) | `feat(ai)`: sikker server-side BYOK og fravalg af AI | #21, #27 |
| [#30](https://github.com/benneknudsen/gaffel/issues/30) | `feat(ai)`: generér validerede opskriftsudkast med samtykke | #29, #27, #25 |
| [#31](https://github.com/benneknudsen/gaffel/issues/31) | `feat(ai)`: Copilot med læseværktøjer og brugerbekræftede forslag | #30, #26 |
| [#32](https://github.com/benneknudsen/gaffel/issues/32) | `feat(pwa)`: indkøbsliste fungerer offline med sikker synkronisering | #26 |
| [#33](https://github.com/benneknudsen/gaffel/issues/33) | `chore(drift)`: selvhost med persistent data og testet restore | #21, #26 |
| [#34](https://github.com/benneknudsen/gaffel/issues/34) | `research(bon)`: mål parser og OCR på anonymiserede kvitteringer | #28 |
| [#35](https://github.com/benneknudsen/gaffel/issues/35) | `test(v1)`: verificér samlet brugerforløb, sikkerhed og releasegate | #22, #23, #26, #27, #28, #31, #32, #33, #34 |

Arbejdsrækkefølgen ovenfor mapper til issues sådan: 1 → #19–#20; 2 → #21–#23; 3 → #24–#26; 4 → #27; 5 → #29–#31; 6 → #28 og #34; 7 → #32–#33 og den samlede accept i #35.

## Historiske statusudsagn

Disse udsagn var sande eller nødvendige i en tidligere fase og er nu historik. De er rettet i README, `docs/HANDOFF.md` og `docs/issues/00-RAEKKEFOELGE.md` i dette issue.

| Dokument (før #18) | Ældre udsagn | Faktisk status |
|---|---|---|
| `README.md` | "Kodewelle 1 er i gang"; næste skridt var #3 | Alle welle 1-issues #2–#7 og #9 er merged; welle 1 er afsluttet |
| `README.md` | Data, PWA og AI SDK er "v2-arbejde" | De er v1-opgaver: #21–#22, #32 og #29–#31; ingen af dem er i repoet endnu |
| `docs/HANDOFF.md` §2 | Stacken beskrevet som samlet og installeret | Stacken er målsætningen; kun Next, React, ui-sdk og Lenis er faktisk installeret |
| `docs/HANDOFF.md` §4 | 48 opskrifter som data | Prototypens demodata; ikke produktionsdata og ikke gemt i en database |
| `docs/issues/00-RAEKKEFOELGE.md` | #3 var "næste", #4–#7 ventede | Historisk; alle er merged i PR #13–#17 |

## Opgave og accept (issue #18)

- [x] En vedligeholdt version af v1-afgrænsningen ligger i `docs/` på feature-branch via normal issue-pipeline; tidligere fase-/statusudsagn er markeret som historiske hvor de er i konflikt.
- [x] `README.md`, `docs/HANDOFF.md` og `docs/issues/00-RAEKKEFOELGE.md` er opdateret, så afsluttet første bølge og resterende v1-arbejde fremgår uden at påstå attester, funktioner eller godkendelser der mangler.
- [x] De faktiske GitHub-afhængigheder og kilde-/AI-grænser er dokumenteret; ingen produktionskode eller hemmeligheder er ændret.
- [x] Dokumentationsændringen er verificeret mod aktuelle issues og `npx tsc --noEmit && npm run build` i arbejdstræet.

Det sidste punkt er markeret efter en kørsel i den faktiske arbejdstræ 12. december 2026: `npx tsc --noEmit && npm run build` gik igennem med exit 0. En grøn dokumentationsgate er ikke en produktaccept af v1, og ingen test- eller CI-status påstås ud over denne lokale gate.
