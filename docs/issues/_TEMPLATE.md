---
title: "feat(<område>): <hvad der bliver muligt, i bydeform>"
labels: ["type: feature", "area: <ui|data|pwa|ai|infra>", "wave: <1|2|3>"]
branch: feat/<kort-slug>
depends_on: []
gate: "npm run check && npx tsc --noEmit && npm test -- --run"
---

## Kontekst

Hvorfor findes issuet. Henvis til `docs/HANDOFF.md` §n og `docs/kodefase-beslutninger.md` §1.n —
ikke til en samtale. Prototypen er kilden: `design/reference/<fil>`.

## Omfang

- Hvilke filer der oprettes eller ændres, med stier.
- Hvilke komponenter/data der flyttes fra prototypen, og hvad de hedder i koden.

## Uden for omfang

Det der ligner en naturlig udvidelse, men ikke skal med her. Ét punkt pr. linje.

## Accept

- [ ] Målbar adfærd, ikke en hensigt. "Titel x=221 ved 1280 px", ikke "ser rigtigt ud".
- [ ] Adfærd ved 320, 390 og 1280 px, uden vandret overløb.
- [ ] Trykflader mindst 44 px.
- [ ] Reduced motion giver en statisk gengivelse, ikke en tom flade.
- [ ] Ingen hex-farve uden for `design/tokens.css`.

## Bevis

Kommandoer der skal køres, og hvad outputtet skal vise. Porten skal køres i den faktiske
arbejdstræ — ikke citeres fra en tidligere kørsel.
