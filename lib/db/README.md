# lib/db — kontrakt for #22 og #23

Server-side SQLite-fundament (issue #21). **Importér kun fra `lib/db/index.ts`**
(`@/lib/db` eller relativt `../lib/db`). Alt andet i denne mappe er internt.

## Reglerne

1. `getDb()` er den eneste vej til en forbindelse. Den er lazy: import åbner
   ingen fil, så `next build` ikke rører databasen. Sti fra `GFAFFEL_DB_PATH`,
   default `./.data/gaffel.db`; mappen oprettes ved første kald.
2. `withHousehold(id)` er den eneste vej til husstandsdata. Hver metode lægger
   selv `WHERE household_id = ?` på — kalderen filtrerer aldrig i hånden.
   Opslag på en fremmed husstands række kaster `OwnershipError` (i modsætning
   til `null` for "findes ikke"), så import kan skelne fremmed ejerskab fra
   ugyldigt data.
3. `migrate()` kan kaldes fra en route handler eller et script uden kørende
   Next-server. Idempotent: anden kørsel giver `applied: []`.
4. Typerne `Household`, `SetupRecord`, `WeekRecord`, `WeekItemRecord` og
   `OwnRecipeRecord` er eksporterede og navngivne — annotér form-state med dem
   i stedet for at inferere. Det samme gælder input-typerne til create/update
   pr. tabel: `NewHousehold`, `NewSetup`/`UpdateSetup`, `NewWeek`/`UpdateWeek`,
   `NewWeekItem`/`UpdateWeekItem` og `NewOwnRecipe`/`UpdateOwnRecipe`.
5. Client components (`"use client"`) må aldrig importere herfra
   (beslutningslog §2.3). Data hentes i server components og sendes som props.
   Håndhæves mekanisk af testen i `test/db.test.ts`.
6. `OwnershipError` og `household_id` må **aldrig** serialiseres til en
   klient. #22/#23 skal fange `OwnershipError` i route handlers/server
   components og mappe den til en generisk 404/403 (uden husstands-id'er,
   fejltekst eller ejerskabsoplysninger i responsen) — og stripping
   `household_id` fra alle records før de sendes som props/svar.

Eksporteret overflade: `getDb`, `migrate`, `withHousehold`, `assertOwnership`,
`OwnershipError`, `createHousehold`, `ensureHousehold`, `getHousehold`,
`listHouseholds`, typerne `Household`, `SetupRecord`, `WeekRecord`,
`WeekItemRecord`, `OwnRecipeRecord`, `NewHousehold`, `NewSetup`,
`UpdateSetup`, `NewWeek`, `UpdateWeek`, `NewWeekItem`, `UpdateWeekItem`,
`NewOwnRecipe`, `UpdateOwnRecipe`, `MigrationResult`.
Ingen eksporteret funktion tager en rå SQL-streng eller returnerer rækker
uden `household_id` (undtagen `Household` selv, som er roden).

## Eksempel til #22 (import af browserdata)

```ts
import { migrate, ensureHousehold, withHousehold } from '@/lib/db';
migrate();
const household = ensureHousehold('Familien'); // find-or-create: samme navn ved re-import giver samme husstand
const repo = withHousehold(household.id);
const week = repo.weeks.getByYearWeek(2026, 46) ?? repo.weeks.create({ year: 2026, week_number: 46 });
```

Idempotens-nøglerne importen kan stole på: `weeks` er unik på
`(household_id, year, week_number)`, `week_items` på `(week_id, kind, slot)`
og `own_recipes` på `(household_id, source_id)` (`source_id` er NULL for
retter uden ekstern kilde). Opslag/opdatering via de tilhørende
`getByYearWeek`/`getByWeekKindSlot`/`getBySourceId` og `update`-metoderne.

## Eksempel til #23 (`/setup`)

```ts
import { withHousehold, type SetupRecord } from '@/lib/db';

const repo = withHousehold(householdId);
const setup: SetupRecord | null = repo.setups.get();      // null indtil første gem
repo.setups.upsert({ adults: 2, kids: 1, allergens: JSON.stringify(['mælk']) }); // én setup pr. husstand
```

Browser-importen selv (brugerstyret, versioneret, idempotent — accept i #21)
bygges i #22; `/setup`-UI'et bygges i #23. Container/backup er #33.
