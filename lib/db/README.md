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
3. `migrate()` i `lib/db/migrate.ts` er den eneste migrationsmotor og kan
   kaldes fra en route handler eller et script uden kørende Next-server.
   `npm run db:migrate` (`scripts/db-migrate.mjs`) er en tynd CLI-indgang over
   samme funktion — ingen egen SQL-løkke, versionskontrol eller backfill.
   Begge anvender `db/migrations/*.sql` numerisk i én immediate-transaktion pr.
   fil (med gentaget versionskontrol) og derefter engangs-backfillen; idempotent:
   anden kørsel giver `applied: []`. Ved fejl rulles den aktuelle fil og dens
   versionsrække tilbage, tidligere filer består, og en rettet fil kan genkøres;
   appen får fejlen kastet, mens CLI'en skriver `db:migrate failed: …` til
   stderr og afslutter med exit 1 (exit 0 ved succes).
4. Typerne `Household`, `SetupRecord`, `WeekRecord`, `WeekItemRecord`,
   `OwnRecipeRecord`, `OfferRecord` og `OfferTombstoneRecord` er eksporterede
   og navngivne — annotér form-state med dem i stedet for at inferere. Det
   samme gælder input-typerne til create/update pr. tabel: `NewHousehold`,
   `NewSetup`/`UpdateSetup`, `NewWeek`/`UpdateWeek`, `NewWeekItem`/
   `UpdateWeekItem`, `NewOwnRecipe`/`UpdateOwnRecipe` og
   `NewOffer`/`UpdateOffer`. (`NewWeek`/`UpdateWeek` indeholder bevidst ikke
   længere den døde `weeks.offers`-kolonne, #25 runde 9 fund 4.)
5. Client components (`"use client"`) må aldrig importere herfra
   (beslutningslog §2.3). Data hentes i server components og sendes som props.
   Håndhæves mekanisk af testen i `test/db.test.ts`.
6. `OwnershipError` og `household_id` må **aldrig** serialiseres til en
   klient. #22/#23 skal fange `OwnershipError` i route handlers/server
   components og mappe den til en generisk 404/403 (uden husstands-id'er,
   fejltekst eller ejerskabsoplysninger i responsen) — og stripping
   `household_id` fra alle records før de sendes som props/svar.

Eksporteret overflade: `getDb`, `migrate`, `backfillOffersFromWeeks`,
`withHousehold`, `assertOwnership`, `OwnershipError`, `createHousehold`,
`ensureHousehold`, `getHousehold`, `listHouseholds`, typerne `Household`,
`SetupRecord`, `WeekRecord`, `WeekItemRecord`, `OwnRecipeRecord`,
`OfferRecord`, `OfferTombstoneRecord`, `NewHousehold`, `NewSetup`, `UpdateSetup`, `NewWeek`,
`UpdateWeek`, `NewWeekItem`, `UpdateWeekItem`, `NewOwnRecipe`,
`UpdateOwnRecipe`, `NewOffer`, `UpdateOffer`, `MigrationResult`,
`BackfillOffersResult`.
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
`(household_id, year, week_number)`, `week_items` på `(week_id, kind, slot)`,
`own_recipes` på `(household_id, source_id)` (`source_id` er NULL for
retter uden ekstern kilde) og `offers` på
`(household_id, store, item_key, valid_from, valid_to)`. Opslag/opdatering
via de tilhørende `getByYearWeek`/`getByWeekKindSlot`/`getBySourceId` og
`update`-metoderne.

## Tilbud (`offers`, #25)

Migration `0002-offers` opretter `offers`-tabellen: husstandens egne
tilbud som rækker — **ingen `week_id`**, et tilbud gælder efter
`valid_from`/`valid_to`. `price_ore` er NULL ved ukendt pris (aldrig 0),
og ukendte felter fra det oprindelige indlæg bevares i `raw_json`.
`migrate()` kører efter SQL-filerne den engangs-backfill
`backfillOffersFromWeeks()`, der kopierer de gamle `weeks.offers`-blobs
(signaturen beskyttes af markøren `backfill-offers-v1` i `_migrations`,
skrevet i samme transaktion); `weeks.offers` ændres ikke og er død
bagefter. `MigrationResult.backfill` viser backfillens resultat
(`inserted`/`updated`/`skipped`/`households`; alle nul, når markøren
allerede fandtes). Backfillen følger den gamle læsemodel uge for uge i
stigende orden (år, uge) og skriver gennem den samme
`offers.upsert`-fletning som importen (ingen egen SQL): en post i en
senere uge flettes ind i en identisk post fra en tidligere uge —
prisen bevares, når den nye post er pris-løs, `imported_at` bevares,
`user-entered` bevares, og `raw_json` flettes nøglevis — og en
`removedIdentities`-tombstone i uge W sletter identiteten på det
tidspunkt (senere uger kan genoprette den). Når markøren
`backfill-offers-v1` findes, er enhver genkørsel — også en direkte
`backfillOffersFromWeeks()` — en no-op med
`{ inserted: 0, updated: 0, skipped: 0, households: 0, skippedBecause: 'already-applied' }`,
så en genkørsel aldrig kan genoplive et tilbud, husstanden har slettet
via `/tilbud` (markøren skrives af selve backfillen ved en vellykket
kørsel og af `migrate()` i samme transaktion). Kører backfillen alligevel
(fx mod en database med rækker, men uden markør), rører den kun
identiteter, den selv opretter i samme kørsel: poster (og tombstones)
for identiteter, der allerede fandtes før kørslen, tælles i `skipped`
og logges, så rettelser via `/tilbud` aldrig overskrives.
Browser-importen (`/import`) bruger samme vagtsobjekt
(`createOffersReplayGuard` i `lib/tilbud/import.ts`, #25 runde 5): en
tombstone i et snapshot fjerner kun identiteter, importen selv oprettede
i samme kørsel, og en post for en identitet, der fandtes før importen,
springes over — så en manuel (`user-entered`) række aldrig nedgraderes
på pris, label eller proveniens af et snapshot. Den eneste undtagelse er
et eksplicit `overwrite: true` i browser-importen (#25 runde 7): så
gælder vagten ikke for tilbud (poster og tombstones), så flaget også
erstatter eksisterende tilbudsrækker; uden flaget (og altid i backfillen)
består beskyttelsen. Slettede tilbud huskes (#25 runde 9 fund 1):
`offers.remove` (sletningen via `/tilbud`) skriver i samme transaktion en
række i `offers_tombstones` (migration `0003-offer-tombstones`:
`household_id, store, item_key, valid_from, valid_to, removed_at`, unik på
identiteten). Replay-vagten snapper også tombstones ved kørselens start:
en post for en identitet, husstanden har slettet, springes over som
`skipped-tombstoned` (tælles i `offersSkipped`/`skipped`, logges og — i
`/import` — meldes i `skippedPreExisting` med besked om sletningen), så en
re-import af samme snapshot ikke genopliver et slettet tilbud, selv om den
slettede række ikke længere findes i snapshotet af eksisterende rækker.
Kun et eksplicit `overwrite: true` genindfører et tombstonet tilbud (det
rider tombstonen væk); en direkte/manuel `offers.upsert` — husstandens egen
eksplicitte indtastning, uden for vagten — rydder også tombstonen.
`removeByIdentity` (snapshot-tombstones inde i en replay) skriver bevidst
ingen persistent tombstone, så en senere uge i samme replay stadig kan
genoprette identiteten; snapshot-tombstones genanvendes ved hver replay af
samme snapshot. `repo.offers.listTombstones()` lister husstandens
tombstones. En uge-konflikt i
`/import` springer kun ugerækken/`week_items` over; ugens tombstones og
tilbud køres altid (de er husstands-ejede). Kendt begrænsning i
browser-importen (#25 runde 8): en uge kører sine tombstones før sine
egne poster, og ugerne køres i (år, uge)-orden — en sletning, der er
registreret i en lavere uge end posten, fortrydes derfor, når posten
senere i kørslen genopretter identiteten. Det er kun relevant for
item-blobs (tilbud gemt som blob sammen med ugens øvrige data), som
ægte data ikke har.
En post der kun fejler på prisen bevares som række med
`price_ore = NULL` og rå JSON i `raw_json`; en post der slet ikke kan
bruges — og en malformeret tombstone — tælles i `skipped` og logges
med husstand, uge og rå værdi. Malformerede tombstones valideres af den
ene fælles `validateTombstone` (ikke-tekst, tomme og identitetsløse
poster tælles), og identiteter parses fra enderne (butik = første del,
`valid_from`/`valid_to` = sidste to, `itemKey` = resten joinet med `|`),
så en `itemKey` med `|` kan tombstones; `|` i `store` afvises.
Den sammenjoinede `itemKey` trimmes i enderne, præcis som en posts
`itemKey` (#25 runde 8), mens interne mellemrum bevares — så en post
`" x "` (gemt som `x`) fjernes af tombstonen `lidl| x |…`, mens `x | y`
og `x|y` forbliver to forskellige identiteter, og kun den præcise række
fjernes.
`inserted` tæller netto nye rækker
(tilstede efter, fraværende før), `updated` tæller upserts mod rækker
oprettet tidligere i samme kørsel.

```ts
const repo = withHousehold(householdId);
repo.offers.list();                       // nyeste valid_to først
repo.offers.listValid('2026-12-14', '2026-12-20'); // overlappende gyldighed
repo.offers.upsert({ store: 'lidl', item_key: 'kylling', label: 'Hel kylling',
  price_ore: 3995, valid_from: '2026-12-14', valid_to: '2026-12-20',
  imported_at: '…', source: 'manual', source_id: '…',
  provenance: 'user-entered', raw_json: null }); // konflikt opdaterer rækken
repo.offers.remove(offerId);              // true/false; OwnershipError ved fremmed række;
                                          // skriver offers_tombstones i samme transaktion
repo.offers.listTombstones();             // identiteter slettet via /tilbud (runde 9, fund 1)
```

`upsert` validerer med samme regler som `validateImport` (kendt butik,
ikke-tom `label`/`item_key`, `price_ore` er NULL eller et positivt heltal,
`valid_from <= valid_to`, kendt `source`/`provenance` — og parret skal
passe: `manual` ↔ `user-entered`, `json` ↔ `user-imported`) og kaster en
fejl der navngiver feltet. Samme regler håndhæves af `CHECK`s i
migration 0002 (kendt `store`, `length(trim(label)) > 0` og
`length(trim(item_key)) > 0`, datoer på `YYYY-MM-DD`-formen via `GLOB`
og `valid_to >= valid_from`,
`price_ore IS NULL OR (typeof(price_ore) = 'integer' AND price_ore > 0 AND price_ore <= 10000000)`,
kendt `provenance` og source/provenance-par),
så en rå INSERT heller ikke kan omgå dem. At en form-korrekt dato også
er en reel kalendardato (ingen `2026-02-30`) kan SQL-CHECKs ikke
udtrykke; det håndhæves i stedet i `scope.ts`/importvalideringen. Ved identitetskonflikt er fletningen
ikke-destruktiv (identitet og `created_at` bevares altid): en pris-løs
re-import (`price_ore` NULL) sletter ikke en kendt pris, `imported_at`
bevares ved samme identitet, og `raw_json` flettes nøglevis (nye nøgler
oven på gamle, ingen tabte nøgler). En eksisterende
`user-entered`-proveniens (og dens `source`) bliver aldrig til
`user-imported` ved import af samme identitet. Hele upserten er ét
statement — `INSERT … ON CONFLICT (household_id, store, item_key,
valid_from, valid_to) DO UPDATE … RETURNING *` i `scope.ts` (#25 runde 9,
fund 5) — så reglerne ovenfor (COALESCE-pris, bevaret `imported_at`/
`user-entered`, nøglevis `raw_json`-fletning) håndhæves i SQL, og to
samtidige upserts ikke kan kollidere på unik-nøglen med en
find-then-insert-race. `backfillOffersFromWeeks()` kører desuden hele
kørslen (upserts + markør) i én transaktion åbnet af selve funktionen
(#25 runde 9, fund 2), og `migrate()` gentager backfill-markørtjekket som
første statement inde i en immediate-transaktion (#25 runde 9, fund 3),
så to samtidige processer ikke fejler med `SQLITE_BUSY` ved
write-upgrade. `weeks.create`/`weeks.update` kan aldrig skrive den døde
`weeks.offers`-kolonne (#25 runde 9, fund 4): feltet er fjernet fra
`NewWeek`/`UpdateWeek` og strippes også ved runtime, så en kald med
`offers` gemmer `'{}'`.

## Kendt begrænsning: husstands-id uden session-binding (v1)

Husstands-id er i v1 en klient-parameter uden session-binding
(`app/tilbud/actions.ts`, `resolveScope`): server actions tager
`householdId` fra kalderen og tjekker kun, at husstanden findes. Enhver,
der kender en husstands UUID, kan læse og skrive den husstands tilbud
(`/tilbud`-handlingerne og de sider, der tager `?husstand=`). Det er en
kendt v1-begrænsning, ikke en hemmelighed: rigtig binding af husstand til
den loggede bruger hører til i auth-arbejdet (#29), hvor id'et skal komme
fra sessionen og aldrig fra klienten.

## Eksempel til #23 (`/setup`)

```ts
import { withHousehold, type SetupRecord } from '@/lib/db';

const repo = withHousehold(householdId);
const setup: SetupRecord | null = repo.setups.get();      // null indtil første gem
repo.setups.upsert({ adults: 2, kids: 1, allergens: JSON.stringify(['mælk']) }); // én setup pr. husstand
```

Browser-importen selv (brugerstyret, versioneret, idempotent — accept i #21)
bygges i #22; `/setup`-UI'et bygges i #23. Container/backup er #33.
