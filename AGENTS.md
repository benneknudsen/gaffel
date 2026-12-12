# gaffel — regler for kodningsagenter

Projektrod: `/Users/macmini/code/gaffel`. Arbejd herfra og ingen andre steder.

## Porten

```bash
npx tsc --noEmit && npm run build && npm test -- --run --reporter=dot
```

Ingen delvise porte: alle tre kommandoer, i den rækkefølge, i den faktiske arbejdstræ. v1 kører automatiske regressionstests med Vitest (Node-miljø) via `npm test` (#19); UI/E2E er et særskilt issue.

## Ufravigelige regler

- **`design/reference/` er read-only.** Det er den frosne prototype og den visuelle sandhed. Ændringer sker i OpenDesign og hentes med `./scripts/sync-design.sh`, aldrig med en editor.
- **Farver kommer fra `design/tokens.css`.** Ingen hex- eller `rgba()`-literaler i `app/`, `components/` eller `lib/`. Har du brug for en ny farve, er svaret et token eller `color-mix` af et token — ikke en literal.
- **Ingen Tailwind, ingen CSS-moduler, ingen styled-components.** Styling er håndskrevet CSS med tokens, i lag: `@layer od-layout, ui-sdk, tokens, components;` (`app/globals.css`).
- **Sider og layouts er server components.** Interaktivitet ligger i `"use client"`-wrappers; data hentes i server components og sendes ind som props.
- **`npm`, ikke bun eller yarn.** Lockfilen er `package-lock.json`; `npm ci` skal kunne køre fra en ren clone på linux.
- **Sproget i UI'et er dansk, du-form.** Kode, commits og kommentarer er engelsk.
- **Ingen secrets og ingen persondata** i repoet — det er offentligt.

## Før du skriver kode

Læs, i denne rækkefølge:

1. `docs/HANDOFF.md` — ruter, stack, invarianter med målte tal.
2. Det issue du arbejder på i `docs/issues/`.
3. Den prototype-fil issue'et peger på i `design/reference/`, og `grep` i `assets/gaffel.css` frem for at læse alle 1.177 linjer.

## ui-sdk

Before using ui-sdk, follow the ui-sdk skill if it's installed, and read
`node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search
`node_modules/@ui-sdk/react/docs/core.md` by heading, and read `rendering.md` next to it.

## Git

Commit med GitHub-noreply-identiteten. Aldrig push til `main`, aldrig commit på en rød gate. Et issue = en branch = en PR.
