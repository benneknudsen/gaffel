# Database: migrationer og rollback (issue #21, fælles motor #40)

Server-side SQLite via Drizzle + better-sqlite3 (`lib/db/`). Databasen er én
lokal fil — default `./.data/gaffel.db`, styret af env-varen `GFAFFEL_DB_PATH`.
Der er ingen produktion med data endnu; alt herunder er udviklings- og
self-host-drift.

## Sådan køres migrationer

`migrate()` i `lib/db/migrate.ts` er den **eneste migrationsmotor** — både app
og CLI bruger den. Den læser `db/migrations/*.sql` sorteret numerisk, holder
styr på anvendte versioner i tabellen
`_migrations(version TEXT PRIMARY KEY, applied_at TEXT)` og returnerer
`{ applied: string[], skipped: string[], backfill }`. Den kan kaldes fra en
route handler eller et script uden en kørende Next-server:

```ts
import { migrate } from '@/lib/db';
migrate(); // første gang: applied: ['0001-init', '0002-offers', '0003-offer-tombstones']
           // anden gang: applied: [], skipped: samme versioner
```

Praktisk: `getDb()` opretter mappen og filen ved første kald (lazy — import
alene åbner intet), og `npm ci` + `npm test` på Linux kører hele forløbet mod
en midlertidig sti pr. test (`test/db.test.ts`). En ny migration er en ny fil
`db/migrations/0004-….sql` — aldrig redigering af en fil der allerede er kørt.
Efter SQL-filerne kører `migrate()` engangs-tilbudsbackfillen
`backfillOffersFromWeeks()` (fra `lib/db/offers-backfill.ts`) under markøren
`backfill-offers-v1` i `_migrations`, skrevet i samme transaktion som
backfillen. Markøren er bogholderi, ikke en SQL-version: den står aldrig i
`applied`/`skipped`, og den lander præcis én gang.

Den kørende sti til at anvende migrationer uden en Next-server er
`npm run db:migrate` (`scripts/db-migrate.mjs`, sti fra `GFAFFEL_DB_PATH`).
CLI'en er en tynd indgang, der importerer og kalder den samme `migrate()` fra
`lib/db/migrate.ts` (Node 22 stripper TypeScript-typerne direkte, og scriptet
løser kun de extension-løse relative importer) — den har ingen egen SQL-løkke,
egen versionskontrol eller egen backfill:

```bash
npm run db:migrate   # første gang: applied: ["0001-init","0002-offers","0003-offer-tombstones"]
                     # anden gang: applied: [], skipped: ["0001-init","0002-offers","0003-offer-tombstones"]
```

CLI'en udskriver `applied: [...]` og `skipped: [...]` som JSON og afslutter
med exit 0 ved succes og exit 1 ved fejl (fejlbeskeden skrives til stderr som
`db:migrate failed: …`). App og CLI deler dermed både rækkefølge,
transaktionsgrænser, race-genkontrol og backfill-semantik; det afhænger ikke
af, hvilken indgang der blev kørt.

Migrationsfiler må **ikke** indeholde `BEGIN`/`COMMIT`, `VACUUM` eller
`PRAGMA`. Filerne køres inde i better-sqlite3s egen transaktion
(`sqlite.transaction(...).immediate()` pr. fil, se “Hvad der sker ved fejlet
migration” herunder), og en indre `BEGIN`/`COMMIT` (eller `VACUUM`/`PRAGMA`
inde i en transaktion) vil fejle ved hver boot — migrationen bliver aldrig
anvendt, og appen starter aldrig mod et opdateret schema. Skriv kun ren
DDL/DML uden transaktions- eller pragmakontrol; transaktionen ejes af
`migrate()`.

## Hvad der sker ved fejlet migration

Hver migrationsfil køres i **én umiddelbar transaktion** (`BEGIN IMMEDIATE`):
både SQL'en, den gentagne versionskontrol (så en anden proces, der lige har
anvendt versionen, rapporteres som `skipped`) og indsættelsen af versionsrækken
i `_migrations` ligger i samme transaktion. Fejler SQL'en, rulles transaktionen
tilbage — tabellerne fra den halve fil findes ikke, og versionen er ikke
registreret. Tidligere filer og deres versionsrækker består, også backfillens
markør. En rettet fil kan derefter køres igen fra en ren tilstand i stedet for
at fortsætte midt i den.

Fejlen kastes videre til kalderen; der er ingen tavs fortsættelse over en
brudt migration. I appen får kandidaten fejlen; i CLI'en fanges den, skrives
til stderr, og processen afslutter med exit 1. Backfillen følger samme mønster:
markørtjekket gentages som første statement inde i en immediate-transaktion,
og både backfillens rækker og markøren rulles tilbage hvis den fejler.

## Rollback

Ingen produktion har data endnu, så rollback er ødelæggelse af det lokale
filfundament, ikke en datamigration:

1. Revert det commit der indførte den dårlige migration (`git revert <sha>`).
2. Slet den lokale databasefil sammen med dens WAL/SHM-sidefiler:
   `rm -f .data/gaffel.db .data/gaffel.db-wal .data/gaffel.db-shm`
   (eller hele `.data/`-mappen; den er git-ignoreret sammen med `*.db*`).
3. Kør `migrate()` igen (eller `npm run db:migrate`) — den genskaber schemaet
   fra de resterende migrationsfiler, og anden kørsel er en no-op
   (`applied: []`).

Når der engang findes rigtige husstandsdata, gælder denne simple rollback
ikke længere: så kræver det backup før migration og en fremadrettet
reparerende migration (det er issue #33, container/backup). Indtil da er
`.data/`-filen altid rekonstruktibel fra repoet alene.
