# OpenDesign Prompts — "GAFFEL" (Dansk AI-Madplan, Tilbud & Kvitterings-Workbench)

Her er **2 komplette, skarpt skårne OpenDesign-prompts** baseret på dine 5 referencebilleder (`monte`, `touchy coffee`, `Càphê Roasters`, `nunc.` og `allO`) og bygget efter alle reglerne i `avoid-slop-ui` (nul emoji, nul lilla AI-gradients, maksimalt 2 skrifttyper med `tabular-nums`, streng farvepalet og **100% ægte danske data** fra din Uge 45 madplan-session og dine Lidl/REMA/Netto-kvitteringer).

* **VERSION 1: "Terracotta Roast & Receipt" (`monte` + `touchy coffee` + `Càphê Roasters`)**
  Varm, taktil, dristig og karakterfuld. Arbejder med dyb brændt terracotta (`#B75D34`), varm pergament-creme (`#FAF6F0`), espresso-blæk (`#231916`), finurlige bølgede/scalloped SVG-delere (som på Càphê Roasters og Monte), monoline mad-illustrationer og en bund-ticker i bedste Touchy Coffee-stil.
* **VERSION 2: "Warm Alabaster & Apricot Craft" (`nunc.` + `allO`)**
  Lys, luftig, ultra-raffineret nordisk produkt-æstetik. Arbejder med varm alabaster/havre-baggrund (`#F4EFE8`), centreret svævende pill-navigation (`9999px` radius som `nunc.`), redaktionelle serif-kursiver (*"Uge 45 — 4 aftensmåltider"*) og koral/abrikos-accenter (`#F47458` / `#F8B36A`) kombineret med en knivskarp Split-Screen Uge-Copilot.

---

## SÅDAN BRUGER DU DEM I OPENDESIGN
Kopiér hele blokken under **Version 1** (eller **Version 2**) og indsæt den direkte i OpenDesign.

---

# VERSION 1: "TERRACOTTA ROAST & RECEIPT"
*(Inspireret af Monte, Touchy Coffee & Càphê Roasters — Varmt, redaktionelt, taktilt håndværk)*

```text
Design a complete, multi-screen desktop + mobile web application in Danish called "gaffel" — a household meal-planning, supermarket deal-matching, smart grocery list, and receipt-reconciliation workbench paired with a context-aware weekly AI Copilot.

### 1. AESTHETIC DIRECTION & VISUAL REFERENCES
Channel the warm, tactile, artisanal hospitality aesthetic of indie coffee roasters and culinary print magazines (specifically Monte Newcastle, Touchy Coffee, and Càphê Roasters), translated into a high-precision daily utility tool:
- Rich terracotta and warm parchment surfaces that feel like heavy cotton paper and printed butcher-shop receipts.
- Architectural layout framing with thin 1px solid espresso hairlines (`#231916`), subtle scalloped/wavy SVG section borders between the header/hero banner and the workbench, and compact stadium-pill buttons (`border-radius: 9999px`).
- Custom minimalist monoline vector ink illustrations in deep espresso (`#231916`, 2px stroke, no fill) used sparingly as editorial stamps (a steaming soup pot, a leek stalk, a folded paper receipt).

### 2. STRICT COLOR PALETTE (NO OTHER HUES ALLOWED)
Follow a strict 70-20-10 split. Every background, border, badge, text node, and icon MUST use ONLY these tokens:
- Primary Workbench Surface (70%): Warm Parchment Cream `#FAF6F0`
- Elevated Card / Receipt Surface: Crisp Alabaster `#FFFDF9`
- Secondary Muted Surface / Input Well: Warm Stone `#EFE9DF`
- Hero Banner, Sticky Sidebar Header & Accent Block (20%): Burnt Terracotta `#B75D34` (with `#FAF6F0` cream text)
- Primary Ink / Typography / Borders (10%): Deep Espresso `#231916` (1px solid `#231916` for active borders; `rgba(35, 25, 22, 0.14)` for structural grid hairlines)
- Muted Secondary Ink: Roasted Taupe `#6E5D54`
- Semantic Tokens (flat fills only):
  - Savings / Deal Active / Matched Receipt Line: Deep Herb Green `#224234` (background pill `#E3ECE6`)
  - Date-Restricted Offer Warning (e.g. "Gælder først tors 5/11"): Warm Mustard `#D98A2B` (background pill `#FDF3E1`, text `#5C3608`)
  - Locked / Crimson Stamp Accent: Càphê Crimson `#D92B2B`

### 3. TYPOGRAPHY & BASELINE RULES (MAXIMUM 2 TYPEFACES)
- Display & Dish Titles: "Newsreader" or "Instrument Serif" (high-contrast editorial serif). Use Regular (400) and Medium (500), with Italic for week sub-labels and culinary notes. Tight tracking (`-0.02em`), line-height `1.15`.
- UI, Prices, Quantities, Receipt Rows & AI Chat: "Plus Jakarta Sans" (400, 500, 600, 700) with `font-variant-numeric: tabular-nums` enforced on ALL prices, weight units (`kr/kg`), dates, and receipt sums so columns align vertically to the pixel.
- Spacing & Radius Scale: 8px baseline grid (`4px`, `8px`, `16px`, `24px`, `32px`, `48px`). Card radius `12px`; interactive buttons and context chips `9999px` (full stadium pill).

### 4. STRICT ANTI-SLOP PROHIBITIONS (DO NOT VIOLATE)
- NO emojis anywhere in the interface (0 emojis in headings, buttons, chat messages, category headers, or badges). Use crisp 1.5px monoline SVG icons or typographic numerals (`01`, `02`, `03`, `04`).
- NO CSS gradients, NO glowing auras, NO `backdrop-blur` glassmorphism, and NO heavy drop-shadows. Use flat fills and 1px solid borders for elevation.
- NO "fingernail feature cards" (no rounded boxes with a decorative icon, generic title, and one line of filler text).
- NO generic AI placeholder text ("Lorem ipsum", " Dish 1", "John Doe"). Render the exact Danish household data specified below.
- NO decorative badges that cannot change state (no pulsing "AI Live" or "Verified" dots). Every pill on screen represents a toggleable filter, a lock state, or a date constraint.
- NO tech-stack footnotes or marketing hype taglines ("Built with Next.js", "Supercharge your kitchen"). This is a real tool screen, not a SaaS landing poster.

### 5. ARTBOARDS & LAYOUT STRUCTURE TO GENERATE ON CANVAS
Create 3 side-by-side desktop artboards (`1440x1024px`) plus 1 companion mobile artboard (`390x844px`):

#### ARTBOARD 1 (1440x1024): "Uge 45 — Det Levende Madbræt & Uge-Copilot" (Draft & Sparring State)
- **Top Utility Header (`56px` height, `#FAF6F0` background, 1px bottom border):**
  - Left: Stadium pill nav (`UGE 45 · 2.–8. NOV`), household indicator (`2 VOKSNE + 1 BARN (SOMMER)`).
  - Center: Brand wordmark `gaffel` in lowercase editorial serif (`28px`, `#231916`).
  - Right: Store Duel Switcher pill (`Én butik: LIDL 198,35 kr` vs `REMA 1000 234,80 kr` vs `Kombi 189,40 kr`) + Primary solid espresso pill CTA: `Lås ugens madplan ->`.
- **Main Split Workspace (Left 65% Weekly Board / Right 35% Docked Uge-Copilot):**
  - **Left Column — Store Duel Bar & 4 Meal Slots (`01` to `04`):**
    - Top Banner inside Left Column: A warm terracotta bar (`#B75D34` with a subtle Càphê-style wavy bottom edge) showing the live store calculation: `Lidl Silkeborg sparer jer 36,45 kr i denne uge sammenlignet med REMA 1000 · 7 af 11 nøglevarer er på avis-tilbud`.
    - **2x2 Grid of Dish Cards (`#FFFDF9` surface, `1px solid #231916`, `12px` radius):**
      - **Slot 01 (LOCKED):** Number `01 · MANDAG` in tracked uppercase. Status pill: `LÅST AF NANNA` (solid `#231916` pill). Title in Serif: *Kartoffel-porre-suppe med sprøde bacontern & purløg*. Child note row: `Til Sommer: Blend helt glat før krydring; bacon og blødt brød i egen skål`. Price breakdown footer (`tabular-nums`): `Tilbud: 24,95 kr` + `Prisbog (normalpris): 14,00 kr` = **`38,95 kr i alt`** (`Lidl bacon i tern 200g: 12,95 kr · 64,75 kr/kg`). Action pills: `Låst` (active), `Skift ret`.
      - **Slot 02 (LOCKED):** Number `02 · TIRSDAG`. Status pill: `LÅST AF NANNA`. Title in Serif: *Friske vietnamesiske forårsruller med marineret kylling, mango & peanutdip*. Child note row: `Til Sommer: De-konstrueret tallerken med milde kyllingestrimler, agurkestave, mango og rispapir`. Price breakdown footer: `Tilbud: 39,00 kr` + `Prisbog: 28,50 kr` = **`67,50 kr i alt`**.
      - **Slot 03 (AI SUGGESTION — DATE WARNING):** Number `03 · TORSDAG`. Warning badge in Warm Mustard (`#FDF3E1` fill, `#5C3608` text): `TILBUD GÆLDER FØRST TORSDAG D. 5/11`. Title in Serif: *Ovnbagt hel kylling med rosmarin-kartofler & sprød hvidkålssalat*. Child note row: `Til Sommer: Kyllingelår delt i mundrette stykker + ovnkartofler og gnavegrønt`. Price footer: `Rema/Lidl Hel kylling 1200g: 39,00 kr (32,50 kr/kg)` + `Hvidkål: 3,00 kr` = **`49,90 kr i alt`**. Action pills: `Lås ret`, `Foreslå anden`.
      - **Slot 04 (AI SUGGESTION):** Number `04 · FREDAG`. Badge: `AI FORSLAG · FRA TILBUDSAVIS`. Title in Serif: *Kremet pastapande med salsiccia-kødboller, rød peberfrugt & revet Grana Padano*. Child note row: `Til Sommer: Tag en portion fars fra før chili/fennikel til milde minikødboller`. Price footer: `Tilbud: 29,00 kr` + `Prisbog: 13,00 kr` = **`42,00 kr i alt`**. Action pills: `Lås ret`, `Foreslå anden`.
  - **Right Column — Kontekst-bevidst Uge-Copilot (`#EFE9DF` panel, 1px left border):**
    - Panel Header: `UGE 45 SAMTALE & ASSISTENT` + Model routing indicator pill (`BYOK · DeepSeek V4.1 Flash`).
    - **Active Context Pills Row (clickable toggles above chat):**
      `2/4 retter låst` · `Lidl + REMA 1000 (8600)` · `Basislager: 14 varer hjemme` · `Sommer-filter: Aktivt` · `Prisbog: 84 priser`
    - **Conversation Thread (showing concise tool-driven updates, not walls of text):**
      - User bubble: *"Kig i REMA og Lidl. Nanna ønsker kartoffel-porre-suppe med bacon og friske forårsruller. Find på de to sidste retter, men ingen fisk eller and."*
      - Assistant card: Short text + structured diff chip (`Opdaterede Slot 01–04 · Fandt hel kylling til 39 kr, men bemærk at tilbuddet først gælder torsdag d. 5/11, så jeg har placeret den på Torsdag`).
      - User bubble: *"Vi har allerede porrer, hvidløg og piskefløde hjemme. Kan det bedst betale sig at handle det hele i Lidl?"*
      - Assistant card: Structured comparison table inside chat (`Lidl samlet: 198,35 kr` vs `REMA samlet: 234,80 kr` · `Markerede Porrer, Hvidløg og Piskefløde som 'Har hjemme' (-31,90 kr)`).
    - **Bottom Input Box:** Text field *"Skriv til uge 45 (fx 'byt fredagsretten' eller smid kvittering ind)..."* + paperclip receipt-upload trigger + solid terracotta send pill.
- **Bottom Ticker Strip (`32px` height, Touchy Coffee style, `#231916` background, `#FAF6F0` uppercase monospace/tabular text):**
  `UGE 45 PRIS-STATUS: 4 RETTER PLANLAGT · ESTIMERET KURV: 198,35 KR (HERAF 112,95 KR TILBUD / 85,40 KR NORMALPRIS FRA PRISBOG) · 3 INGREDIENSER TRUKKET FRA BASISLAGER`

#### ARTBOARD 2 (1440x1024): "Låst Uge — Smart Indkøbsliste & Kvitterings-Afstemning (Plan vs. Diverse)"
Shows the screen after the user clicked `Lås ugens madplan` and uploaded their photo receipt from Lidl Silkeborg:
- **Left Half — Den Låste Indkøbsliste (Grouped by Supermarket Aisle):**
  - Header: `UGE 45 · LÅST INDKØBSLISTE · LIDL SILKEBORG` with filter pills: `Alle (14)` · `Mangler at købe (0)` · `Har hjemme / Basislager (4)`.
  - Clean tabular rows with checkboxes, quantity needed across dishes, pack size, unit price (`kr/kg`), and source badge (`AVISTILBUD` in green vs `PRISBOG NORMALPRIS` in neutral stone):
    - *Grønt:* `Kartofler 1,5 kg` (Til Ret 01 + 03) — `12,00 kr` | `Rød peberfrugt 2 stk` (Til Ret 02 + 04) — `6,00 kr (Tilbud)` | `Hvidkål 1 stk` (Til Ret 03) — `3,00 kr (Tilbud)`.
    - *Har Hjemme (struck through in muted taupe `#6E5D54`, 0 kr at register):* `Porrer 1 bundt (Har hjemme)` · `Piskefløde 500 ml (Har hjemme)` · `Hvidløg & Soyasauce (Basislager)`.
- **Right Half — Kvitterings-Afstemning ("Madplan vs. Diverse Indkøb"):**
  - Designed like an editorial butcher/coffee receipt card (`#FFFDF9`, `1px solid #231916`, subtle serrated/scalloped top edge).
  - Header: `KVITTERING AFSTEMT · LIDL SILKEBORG (02.11.2026)` with arithmetic verification pill: `SUM VALIDERET: 247,00 KR (AFVIGELSE: 0,00 KR)`.
  - **Two-Bucket Split Summary Bar:**
    - Bucket A (Terracotta `#B75D34`): **`Madplan (Uge 45): 176,45 kr (71%)`** — `42,10 kr sparet via avis + Lidl Plus`.
    - Bucket B (Deep Espresso `#231916`): **`Diverse & Øvrige indkøb: 70,55 kr (29%)`** — `Husholdning, snacks & morgenmad`.
  - **Line-by-Line Interactive Allocation Table (`tabular-nums`):**
    Each receipt line shows: Raw Receipt Text | Gross Price | Discount (`Lidl Plus` / `Avisrabat`) | Net Price | Toggle Pill (`[Madplan · Ret 01]` vs `[Diverse]`):
    1. `Røget bacon i tern 200g` — `14,95` · `Avisrabat -2,00` -> **`12,95 kr`** -> Pill: `Madplan · Ret 01` (`Ny prisbog-historik gemt`)
    2. `Kyllingebrystfilet 500g` — `39,95` · `Lidl Plus -5,00` -> **`34,95 kr`** -> Pill: `Madplan · Ret 02`
    3. `Frisk mango 2 stk` — `20,00` · `Meget for pengene -5,00` -> **`15,00 kr`** -> Pill: `Madplan · Ret 02`
    4. `Opvasketabs All-in-1` — `38,95` -> **`38,95 kr`** -> Pill: `Diverse · Husholdning`
    5. `Skyr Vanilje 1000g` — `21,60` -> **`21,60 kr`** -> Pill: `Diverse · Morgenmad`
    6. `Børnesnacks / Figurstænger` — `10,00` -> **`10,00 kr`** -> Pill: `Diverse`
  - Bottom CTA button: `Gem 9 opdaterede priser i Prisbogen & opdater Basislager ->`.

#### ARTBOARD 3 (1440x1024): "Quick-Setup Onboarding & BYOK AI-Forbindelse" (For Friends, Family & Self-Hosting)
- A clean 3-step horizontal workbench card on `#FAF6F0` background showing how a friend cloning the GitHub repo sets it up in 30 seconds:
  - **Step 01 · Husstand & Smagsprofil:** Adults/Children counter (`2 voksne`, `1 barn`), child-friendly rule toggle (`Tag børneportion fra før chili/stærke krydderier`), disliked ingredients tags (`Ingen indmad`, `Ingen hel fisk`).
  - **Step 02 · Lokale Butikker & Postnummer:** Postal code input (`8600 Silkeborg`) + toggleable store cards with live offer counts (`Lidl · 142 tilbud`, `REMA 1000 · 98 tilbud`, `Netto · 164 tilbud`).
  - **Step 03 · Vælg AI-Motor (BYOK eller Offline):** 4 clean selectable radio rows (`1px solid #231916`):
    1. `Google Gemini Flash (Gratis API-nøgle på 30 sek — understøtter opskrifter + kvitterings-foto)`
    2. `Nous Portal / OpenRouter / OpenAI (Indsæt API-nøgle + model-slug)`
    3. `Lokal Ollama (http://localhost:11434 — 100% offline)`
    4. `Kør uden AI-nøgle (Deterministisk tilbuds-motor + egne opskrifter)`

#### ARTBOARD 4 (390x844): "iPhone PWA i Supermarkedet" (Mobile Companion View)
- Shows the mobile view inside Lidl with one-thumb aisle check-off (`Grønt`, `Kød & Fjerkræ`, `Mejeri`), a floating bottom pill bar with `Spørg Uge 45 AI` and `Scan Kvittering (Kamera)`, using the exact same `#FAF6F0` / `#B75D34` / `#231916` design system.
```

---

# VERSION 2: "WARM ALABASTER & APRICOT CRAFT"
*(Inspireret af `nunc.` & `allO` — Luftig, nordisk præcision, svævende pill-arkitektur & redaktionelle serif-kursiver)*

```text
Design a complete, multi-screen desktop + mobile web application in Danish called "gaffel" — an intelligent meal-planning, supermarket offer-matching, smart shopping list, and receipt-reconciliation workbench with a docked weekly AI Copilot.

### 1. AESTHETIC DIRECTION & VISUAL REFERENCES
Channel the refined, calm European consumer-product aesthetic of "nunc." and "allO":
- Expansive warm alabaster and oat-milk surfaces (`#F3EFEA` and `#FAF7F2`) paired with deep espresso-charcoal typography (`#2B2623`) and warm apricot/coral interactive pills (`#F47458` and `#F8B36A`).
- Signature mixed-font headlines where crisp geometric sans-serif meets expressive high-contrast italic serif (e.g., **"Uge 45 madplan, *skræddersyet* til tilbud."**).
- Strictly full-pill interactive geometry (`border-radius: 9999px`) for the centered floating top navigation bar, store switchers, context chips, and action buttons, contrasted against clean `16px`-radius architectural content cards with `1px solid #E2DBD1` borders.

### 2. STRICT COLOR PALETTE (NO OTHER HUES ALLOWED)
Follow a strict 70-20-10 color allocation. Do not introduce any color outside this token list:
- Base Page Canvas (70%): Warm Oat Alabaster `#F3EFEA`
- Primary Card & Workbench Surface (20%): Soft Ivory `#FAF7F2`
- Elevated / Active Card Surface: Pure Warm White `#FFFFFF`
- Structural Borders & Dividers: Warm Sand Hairline `#E2DBD1` (`1px solid`) and Active Border `#2B2623` (`1px solid`)
- Primary Ink / Headlines / Dark Pill CTA: Deep Espresso Charcoal `#2B2623`
- Secondary Ink / Subtitles / Units: Muted Warm Taupe `#7A7267`
- Brand & Semantic Accents (10% — flat fills only):
  - Primary Interactive Pill Fill (nunc. Apricot): `#F8B36A` (with `#2B2623` dark text)
  - High-Emphasis Action / Deal Highlight (allO Coral): `#F47458` (with `#FFFFFF` text)
  - Savings / Verified Match / Pantry Hit (Deep Forest Sage): `#224234` (pill fill `#E4EFE9`, text `#224234`)
  - Date Constraint Warning ("Gælder først torsdag"): Golden Mustard `#F6C85F` (pill fill `#FEF6DF`, text `#5C4308`)

### 3. TYPOGRAPHY & NUMERIC PRECISION (MAXIMUM 2 TYPEFACES)
- Primary UI, Headlines, Tables & Chat: "Plus Jakarta Sans" (Medium 500, SemiBold 600, Bold 700). Tight headline tracking (`-0.025em`). Enforce `font-variant-numeric: tabular-nums` on every price, weight, percentage, date, and receipt line.
- Editorial Accent Face: "Newsreader Italic" or "Instrument Serif Italic" (Regular Italic 400i, scaled 105% optically) used for italicized emphasis words in headings, dish subtitles, and culinary notes.
- Spacing Scale: 8px grid (`8px`, `12px`, `16px`, `24px`, `32px`, `48px`). All interactive pills `border-radius: 9999px`; cards `16px`.

### 4. STRICT ANTI-SLOP PROHIBITIONS (DO NOT VIOLATE)
- ZERO emojis anywhere in the UI (no food emojis, no sparkles, no check emojis). Use clean geometric flat vector illustrations (allO style: simple lineless polygons in `#F47458`, `#F6C85F`, `#224234`) ONLY in the dish category tags or empty states, and crisp 1.5px stroke SVG icons for controls.
- NO purple/blue SaaS gradients, NO glowing neon borders, NO `backdrop-blur` glass panels. Keep all fills flat and crisp.
- NO generic 3-column "feature cards" with an icon in a box. Use real workbench layouts: structured dish cards, dense aisle-grouped shopping checklists, and a two-column receipt reconciliation ledger.
- NO decorative badges that cannot change state. Every pill is either an active filter, a lock toggle, a store selector, or a date-validity warning.
- NO placeholder filler ("Lorem ipsum", "Recipe Title"). Use the exact Danish data below.
- NO tech-stack labels ("Next.js · TypeScript · Tailwind") or hype copy.

### 5. ARTBOARDS & SCREENS TO GENERATE ON CANVAS
Generate 3 desktop workbench artboards (`1440x1024px`) and 1 mobile companion artboard (`390x844px`):

#### ARTBOARD 1 (1440x1024): "Uge 45 — Madplan-Bræt, Butiks-Duel & Kontekst-AI"
- **Top Floating Pill Navigation Bar (centered horizontally, `860px` wide, `48px` height, `#FAF7F2` fill, `1px solid #E2DBD1`, `9999px` radius):**
  - Left: Bold lowercase logo **`gaffel.`** in `#2B2623`.
  - Center links: `Ugeplan (Uge 45)` (active pill) · `Indkøbsliste (11)` · `Kvitteringer` · `Basislager (14)` · `Prisbog (84)`.
  - Right: Household pill `2V + 1B` and dark charcoal pill button (`#2B2623` fill, `#FFFFFF` text): `Lås uge 45 · 198,35 kr`.
- **Editorial Sub-Header Bar (above the workbench grid):**
  - Left Headline: **"Fire aftensmåltider, *afstemt* med ugens tilbud."** ("afstemt" in Serif Italic).
  - Right Store-Duel Switcher (3 connected pills showing live basket calculation across stores):
    - Pill 1 (Active, `#F8B36A` apricot fill): **`Lidl Silkeborg · 198,35 kr (-36,45 kr)`**
    - Pill 2 (Outline): `REMA 1000 · 234,80 kr`
    - Pill 3 (Outline): `Kombi (2 stop) · 189,40 kr`
- **12-Column Workbench Grid (8 Columns Meal Board on Left / 4 Columns Uge-Copilot Drawer on Right):**
  - **Left 8 Columns — 4 Structured Meal Cards (2x2 Grid, `#FFFFFF` fill, `1px solid #E2DBD1`, `16px` radius):**
    - **Card 1 (Mandag · Låst):** Top row has day tag `MAN 02. NOV` + dark lock pill `Låst (Nanna)`. Dish title: **Kartoffel-porre-suppe med sprøde bacontern**. Subtitle in Serif Italic: *Cremet vinterklassiker — porrer og fløde trækkes fra basislager*. Sommer-børnenote box (`#FAF7F2` well): `Sommer: Blend helt glat; server bacontern og brød separat`. Ingredient & Price Ledger at bottom (`tabular-nums`):
      - `Røget bacon i tern 200g` — `Tilbud 12,95 kr (64,75 kr/kg)`
      - `Kartofler 1 kg` — `Prisbog 10,00 kr`
      - `Porrer & Piskefløde` — `Har hjemme (0,00 kr)`
      - Card Total: **`38,95 kr`** | Actions: `[Låst]` `[Byt ret]`
    - **Card 2 (Tirsdag · Låst):** `TIR 03. NOV` + `Låst (Nanna)`. Title: **Friske forårsruller med kylling, mango & peanutdip**. Subtitle in Serif Italic: *Rispapir, sprødt grønt og varm satay-sauce*. Sommer-børnenote: `Sommer: Anret kylling, mango, agurk og rispapir hver for sig`. Ledger: `Kyllingebryst 500g (Tilbud 34,95 kr)` · `Mango 2 stk (Tilbud 15,00 kr)` · `Rispapir & Grønt (Prisbog 17,55 kr)` -> Card Total: **`67,50 kr`**.
    - **Card 3 (Torsdag · Dato-styret tilbud):** `TOR 05. NOV` + Golden Mustard warning pill (`#FEF6DF` fill, `#5C4308` text): `Tilbud gælder først tors 5/11`. Title: **Ovnbagt hel kylling med rosmarin-kartofler & hvidkålssalat**. Sommer-børnenote: `Sommer: Mildt kyllingelår i tern + ovnkartofler`. Ledger: `Hel kylling 1200g (Torsdagstilbud 39,00 kr · 32,50 kr/kg)` · `Hvidkål (Tilbud 3,00 kr)` · `Rest kartofler fra mandag (0,00 kr)` -> Card Total: **`49,90 kr`**.
    - **Card 4 (Fredag · AI-forslag):** `FRE 06. NOV` + Sage pill `Forslag fra tilbudsavis`. Title: **Kremet pastapande med krydrede kødboller & rød peberfrugt**. Sommer-børnenote: `Sommer: Tag milde kødboller fra før chili`. Ledger: `Hakket grisekød/oksekød (Tilbud 23,00 kr)` · `Rød peber 2 stk (Tilbud 6,00 kr)` · `Pasta & Grana (Prisbog 13,00 kr)` -> Card Total: **`42,00 kr`**.
  - **Right 4 Columns — Uge 45 AI-Copilot (`#FAF7F2` container, `1px solid #E2DBD1`, `16px` radius):**
    - Top bar: **Uge 45 Kontekst-Assistent** + Model pill `BYOK · Gemini 3.7 Flash / Nous`.
    - **Context Memory Strip (compact pills showing what the AI knows about this week):**
      `2 låste retter` · `Lidl vs REMA` · `14 varer hjemme` · `Sommer-tilpasning` · `Ingen fisk/and`
    - **Chat Messages (with inline interactive UI action cards):**
      - User: *"Nanna ønsker kartoffel-porre-suppe med bacon og friske forårsruller. Find på de to sidste retter ud fra REMA og Lidl."*
      - Assistant: *"Jeg har låst Nannas to ønsker på mandag og tirsdag og tilføjet Hel kylling (39 kr fra torsdag d. 5/11) samt Pastapande med rød peber (6 kr)."* + Action Chip: `Flyttede Hel Kylling til Torsdag pga. tilbudsstart 05.11`.
      - User: *"Vi har porrer og piskefløde hjemme. Hvad sparer vi ved at tage hele turen i Lidl?"*
      - Assistant: *"Med porrer og fløde trukket fra koster kurven 198,35 kr i Lidl mod 234,80 kr i REMA 1000 (-36,45 kr). Kartofler (1,5 kg) deles mellem mandag og torsdag, så I undgår madspild."*
    - **Bottom Composer:** Pill input field `"Justér retter, spørg om kilopriser eller upload kvittering..."` + `Upload bon` button + Apricot `#F8B36A` send pill.

#### ARTBOARD 2 (1440x1024): "Indkøbsliste & Kvitterings-Split (Madplan vs. Diverse)"
- **Left 5 Columns — Den Låste Indkøbsliste (`Lidl Silkeborg · Uge 45`):**
  - Shows the locked shopping list grouped by department (`Frugt & Grønt`, `Kød & Fjerkræ`, `Mejeri & Kolonial`, `Allerede hjemme / Basislager`).
  - Each row shows exact recipe cross-references (`Bruges til: Man + Tor`), pack size calculation (`1 pose á 1,5 kg — 0g til overs`), and whether the price comes from **Ugens Tilbudsavis** (`#224234` green pill) or **Husstandens Prisbog** (`#7A7267` neutral pill).
- **Right 7 Columns — Kvitterings-Scanner & Prisbogs-Opdatering:**
  - Header: **"Kvittering afstemt på *øren*."** ("øren" in Serif Italic).
  - Arithmetic validation banner (`#E4EFE9` sage fill): `Lidl Silkeborg 02.11.2026 · 14 varelinjer · 3 Lidl Plus/Avisrabatter (-12,00 kr) · Kvitterings-SUM: 247,00 kr stemmer 100%`.
  - **Visual Split Comparison Card (2 horizontal proportion bars + totals):**
    - **Madplan (Uge 45):** `176,45 kr` (9 varer · `21,90 kr under budget`) — Apricot `#F8B36A` bar.
    - **Diverse & Husholdning (Uden for madplan):** `70,55 kr` (5 varer: Opvasketabs, Skyr, Børnesnacks, Bananer, Mælk) — Charcoal `#2B2623` bar.
  - **Interactive Reconciliation Table (`tabular-nums`):**
    Columns: `Vare på kvittering` | `Listepris` | `Rabat (Lidl Plus / Avis)` | `Nettopris` | `Allokering (Klik for at skifte)` | `Prisbog-effekt`.
    Shows real rows with toggleable pills (`[Madplan: Ret 01]` vs `[Diverse]`) and a bottom primary button in `#F47458` Coral: `Godkend opdeling & opdater Prisbog (84 -> 89 varer)`.

#### ARTBOARD 3 (1440x1024): "Open-Source Quick Setup & BYOK AI-Konfiguration"
- Shows the clean 3-step self-hosted onboarding flow (`01 Husstand & Børnefilter`, `02 Supermarkeder & Postnummer`, `03 BYOK AI-Nøgle: Gemini Gratis / Nous / OpenAI / Lokal Ollama`) designed in the same `#F3EFEA` / `#FAF7F2` / `#F8B36A` pill aesthetic.

#### ARTBOARD 4 (390x844): "Mobil Indkøbs- & Kvitterings-View (iPhone PWA)"
- Compact one-hand mobile interface showing the active Lidl shopping list with large tap targets, aisle headers, a sticky bottom summary pill (`9/11 varer i kurven · 176,45 kr`), and a camera trigger pill (`Scan kvittering`).
```
