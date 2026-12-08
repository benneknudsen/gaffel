Du skriver issues for kodewelle 1 i repoet `benneknudsen/gaffel`. Du har ikke adgang til nogen
samtale, og du skal ikke lede efter en: alt du må bygge på står i fire filer i repoet.

LÆS KUN DISSE
1. `docs/HANDOFF.md` — kontrakten: ruter, stack, invarianter, gates, regler
2. `docs/kodefase-beslutninger.md` — begrundelserne bag hver beslutning (§1.1–§1.17)
3. `docs/issues/_TEMPLATE.md` — formen hvert issue skal have
4. `design/reference/` — prototypen selv: 8 sider, `assets/gaffel.css`, `assets/gaffel.js`,
   `assets/gaffel-plate.js`, `assets/gaffel-timeline.js`

LÆSEPLAN — læs i trin, ikke alt på én gang
Materialet er ca. 530 KB tilsammen, så du skal ikke læsse det hele ind. Rækkefølgen er:

1. `docs/HANDOFF.md` og `docs/issues/_TEMPLATE.md` helt (ca. 7 KB).
2. `docs/kodefase-beslutninger.md` helt — det er den eneste fil hvor begrundelserne står.
3. Per issue: kun den prototype-fil issuet porterer, plus de linjer i `assets/gaffel.css` og
   `assets/gaffel.js` som filen refererer til. `assets/gaffel.css` er 86 KB og `assets/gaffel.js`
   119 KB — læs dem i uddrag med `grep`, ikke fra ende til anden.
4. `assets/gaffel-plate.js` og `assets/gaffel-timeline.js` (74 KB) kun for koketilstanden.

Du skal ikke læse de sider du ikke skriver issues om.

Læs prototypen, ikke en beskrivelse af den. Hvert issue skal kunne forsvares med en henvisning
til en fil og en linje i `design/reference/`, og til et afsnit i `docs/HANDOFF.md`.

KODEWELLE 1
Fem skærme, i denne rækkefølge, fordi de deler layout og data:

1. `index.html` → `/` — ugeoverblikket med fire pladsrætter, pris pr. butik, chips og handlinger
2. `opskrift.html` → `/opskrift/[id]` — opskriftssiden i læsetilstand
3. `opskrift.html?kok=1` → samme rute, kogetilstand — tidsbånd, trin, 3D-flader
4. `shopping.html` → `/indkoeb` — kurven, hylde for hylde, kvittering
5. `ugestart.html` → `/uge/start` — start af uge, aviser, antal aftener

Alt andet (`inspiration`, `setup`, `copilot`, datalaget, PWA, AI-delen) er welle 2 eller 3 og
skal ikke have issues nu. Nævn dem ikke som "senere".

SÅDAN SKAL ISSUES SKÆRES
- Ét lodret snit pr. issue: en skærm, eller en del af en skærm der kan shippes og ses for sig.
- Hvert issue skal kunne køre porten grøn uden at vente på et senere issue. Kan det ikke det,
  hører det sammen med det issue der gør det muligt — eller skal det skæres mindre.
- Første issue må gerne være stilladset (Next 16.4.6, TS strict, ruter, `design/tokens.css`
  flyttet fra prototypen), men kun det der er nødvendigt for at issue 2 kan bygges.
- Rækkefølgen skal fremgå: `depends_on` udfyldes med issue-numre i den rækkefølge du foreslår.
- Ingen issues om refaktorering, "oprydning" eller ting der ikke kan ses i prototypen.

HVAD DER IKKE MÅ SKE
- Ingen kode i issues. Ingen patch, ingen fil der indeholder implementering. Du skriver krav.
- Ingen nye features, tekster, farver eller komponenter der ikke findes i `design/reference/`.
- Ingen tal du ikke har målt eller læst. Skriv "mål det" i stedet for at gætte.
- Ingen "TODO: afklar" uden et konkret spørgsmål. Et issue med et åbent spørgsmål skal sige
  præcis hvad der er uafklaret og hvad svaret ændrer.

LEVERANCE
Skriv ét (1) markdown-issue pr. fil i `docs/issues/` med navnet `NN-slug.md` (`01-scaffold.md`,
`02-index-ugeoverblik.md`, …). Front-matter som i `_TEMPLATE.md`, inklusive `branch`, `labels`,
`depends_on` og `gate`. Brødteksten følger skabelonens fem afsnit.

Til sidst skriver du `docs/issues/00-RAEKKEFOELGE.md`: en tabel med nr., titel, afhængigheder,
hvilken prototype-fil den porterer, og en sætning om hvad der er synligt for brugeren når issuet
er merget. Plus en kort note om hvad du med vilje holdt ude og hvorfor.

Svar til sidst i chatten med: antal issues, den samlede rækkefølge i én linje, og de spørgsmål du
ikke kunne besvare ud fra materialet.
