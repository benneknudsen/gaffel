# Database: migrationer og rollback (issue #21)

Server-side SQLite via Drizzle + better-sqlite3 (`lib/db/`). Databasen er én
lokal fil — default `./.data/gaffel.db`, styret af env-varen `GFAFFEL_DB_PATH`.
Der er ingen produktion med data endnu; alt herunder er udviklings- og
self-host-drift.

## Sådan køres migrationer

`migrate()` i `lib/db/migrate.ts` læser `db/migrations/*.sql` sorteret
numerisk, holder styr på anvendte versioner i tabellen
`_migrations(version TEXT PRIMARY KEY, applied_at TEXT)` og returnerer
`{ applied: string[], skipped: string[] }`. Den kan kaldes fra en route
handler eller et script uden en kørende Next-server:

```ts
import { migrate } from '@/lib/db';
migrate(); // første gang: applied: ['0001-init']; anden gang: applied: []
```

Praktisk: `getDb()` opretter mappen og filen ved første kald (lazy — import
alene åbner intet), og `npm ci` + `npm test` på Linux kører hele forløbet mod
en midlertidig sti pr. test (`test/db.test.ts`). En ny migration er en ny fil
`db/migrations/0002-….sql` — aldrig redigering af en fil der allerede er kørt.

Den kørende sti til at anvende migrationer uden en Next-server er
`npm run db:migrate` (scriptet `scripts/db-migrate.mjs`, sti fra
`GFAFFEL_DB_PATH`):

```bash
npm run db:migrate   # første gang: applied: ["0001-init"]; anden gang: applied: []
```

Migrationsfiler må **ikke** indeholde `BEGIN`/`COMMIT`, `VACUUM` eller
`PRAGMA`. Filerne køres inde i better-sqlite3s egen transaktion
(`sqlite.transaction(...)` pr. fil, se “Hvad der sker ved fejlet migration”
herunder), og en indre `BEGIN`/`COMMIT` (eller `VACUUM`/`PRAGMA` inde i en
transaktion) vil fejle ved hver boot — migrationen bliver aldrig anvendt,
og appen starter aldrig mod et opdateret schema. Skriv kun ren
DDL/DML uden transaktions- eller pragmakontrol; transaktionen ejes af
`migrate()`.

## Hvad der sker ved fejlet migration

Hver migrationsfil køres i **én transaktion**: `sqlite.transaction(...)`
omkring både SQL'en og indsættelsen af versionsrækken i `_migrations`.
Fejler SQL'en, rulles transaktionen tilbage — tabellerne fra den halve fil
findes ikke, og versionen er ikke registreret. Næste `migrate()` prøver
filen forfra fra en ren tilstand i stedet for at fortsætte midt i den.
Fejlen kastes videre til kalderen; der er ingen tavs fortsættelse over en
brudt migration.

## Rollback

Ingen produktion har data endnu, så rollback er ødelæggelse af det lokale
filfundament, ikke en datamigration:

1. Revert det commit der indførte den dårlige migration (`git revert <sha>`).
2. Slet den lokale databasefil sammen med dens WAL/SHM-sidefiler:
   `rm -f .data/gaffel.db .data/gaffel.db-wal .data/gaffel.db-shm`
   (eller hele `.data/`-mappen; den er git-ignoreret sammen med `*.db*`).
3. Kør `migrate()` igen — den genskaber schemaet fra de resterende
   migrationsfiler, og anden kørsel er en no-op (`applied: []`).

Når der engang findes rigtige husstandsdata, gælder denne simple rollback
ikke længere: så kræver det backup før migration og en fremadrettet
reparerende migration (det er issue #33, container/backup). Indtil da er
`.data/`-filen altid rekonstruktibel fra repoet alene.
