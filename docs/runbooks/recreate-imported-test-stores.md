# Recreate the imported test stores

The test stores live in
[the imported fixtures folder](../../apps/nixie/src/test-utils/fixtures/imported/). All 3 stores use
32 zero bytes as the test root key.

At commit `d1cedbd358a99ae9d4e0e94eacd32cab72e14921`, the retired importer wrote the `empty` and
`journey` SQLite stores from the synthetic journey fixtures. `empty` keeps the original actor IDs
and starter rules. `journey` holds invented garden records and two stand-in accounts so a task can
distinguish them. Check `reachable.json` for what the test can read and which erased texts must stay
absent.

The same importer wrote `combined` and the sealed files in `files/` from synthetic test records. Its
passkey belongs to the test authenticator at `nixie.example`. The authenticator builds its signing
key from repeated bytes. The store holds only the passkey's public half.

Release 0.210.1 then turned the tasks of all 3 stores into threads, and the fixtures keep its
schema. The tests check startup and access to imported history, and run any later migrations on a
copy. [The converted store](../../apps/nixie/src/test-utils/fixtures/converted/) went through the
same step.

## Recreate the journey stores

1. In a disposable worktree at the commit above, run `bun install --frozen-lockfile`.
2. In `apps/nixie/src/test-utils/write-imported-journey-store.ts`, use `new Uint8Array(32)` instead
   of random bytes when you write the test root key.
3. From `apps/nixie/src/test-utils`, run the command below. The helper runs the old CLI against both
   test sources and checks that the database files stand alone.

```sh
bun -e '
import { Database } from "bun:sqlite";
import { copyImportedJourneyStore } from "./copy-imported-journey-store.ts";
for (const variant of ["empty", "journey"]) {
  const { store } = await copyImportedJourneyStore(".", variant);
  const bytes = await Bun.file(store.dataPath).bytes();
  await Bun.write(variant + ".db.gz", Bun.gzipSync(bytes));
  using db = new Database(store.dataPath, { readonly: true });
  console.log(variant, db.query("SELECT role, actor_id FROM kernel_actors").all());
}'
```

4. [Turn the tasks into threads](#turn-the-tasks-into-threads) in each store. In the imported
   fixtures folder, replace `empty.db.gz` and `journey.db.gz` with the two results.
5. Each store has its own actor IDs. In `copy-imported-journey-store.test.ts`, set `ownerID` to the
   `empty` store's `owner` ID. Keep the names and rulings of the imported rules even if new
   installations start with different rules.
6. In `copy-imported-journey-store.test.ts`, set `actorID` in the expected `retired` change to the
   `journey` store’s `owner` ID.
7. From the current repo root, run
   `bun run test apps/nixie/src/test-utils/copy-imported-journey-store.test.ts`.

## Recreate the combined store

1. In another disposable worktree at the same commit, run `bun install --frozen-lockfile`. Copy
   `modules/devices/src/test-utils/create-test-authenticator.ts` from this branch to the same path
   there. Export `createFixtureAuthenticator` beside `createTestAuthenticator` in the adjacent
   `index.ts`.
2. In `migration/v1-cli/src/test-utils/copy-combined-v1-import.ts`, import and call
   `createFixtureAuthenticator` in place of `createTestAuthenticator`. Write `new Uint8Array(32)` to
   `rootKeyPath`.
3. From that test helper's folder, run the command below.

```sh
bun -e '
import { copyCombinedV1Import } from "./copy-combined-v1-import.ts";
const copy = await copyCombinedV1Import(".");
if (copy.outcome.kind !== "imported") throw new Error("Import failed");
await Bun.write("combined.db.gz", Bun.gzipSync(await Bun.file(copy.dataPath).bytes()));
console.log(copy.dataPath);'
```

4. Query the database at the printed path for the two copies of the photo.

```sql
SELECT feature, short_id
FROM events_short_ids JOIN files_files ON file_id = subject_id
WHERE subject_type = 'files.file' AND feature IN ('images', 'screens') AND media_type = 'image/png';
```

5. In `start-imported-history.test.ts`, set `photoFile` to the `images` short ID and `widgetFile` to
   the `screens` short ID. The test reads the code run ID from `files.list` for both meter files.
   The files keep that link in `files_files.made_with_id` after the migration removes it from
   `code_outputs`.
6. [Turn the tasks into threads](#turn-the-tasks-into-threads) in the store. In the imported
   fixtures folder, replace `combined.db.gz` with the result, and replace `files/` with the
   generated `v2-files/` folder. Keep the generated file names so the store can find the files.
7. From the current repo root, run
   `bun run test apps/nixie/src/test-utils/start-imported-history.test.ts`.

## Turn the tasks into threads

1. In a disposable worktree at the tag `v0.210.1`, run `bun install --frozen-lockfile`.
2. Unpack the store to `<folder>/nixie.db`, and write its root key to `<folder>/root.key` with mode
   `600`.
3. From `apps/nixie/src`, run the command below with `FOLDER` set to that folder. It starts nixie on
   the store with every worker held, so nothing comes due and no model runs. Expect: `convert`, and
   the file `<folder>/store.db.gz`.

```sh
bun -e '
import { Database } from "bun:sqlite";
import { openInstallation } from "@heynixie/kernel";
import { manualClock, startManualHost } from "@heynixie/kernel/test-utils";
import { openRootKeyRing } from "@heynixie/store-sqlite";
import { openInlineStore } from "@heynixie/store-sqlite/test-utils";
import { buildNixie } from "./start/build-nixie.ts";
import { NIXIE_ROLES } from "./start/constants.ts";
import { systemIDs } from "./start/system-ids.ts";
import { readNeedsThreadUpgrade } from "./upgrade/read-needs-thread-upgrade.ts";
const path = process.env.FOLDER + "/nixie.db";
const db = new Database(path);
const last = db.query("SELECT max(at_ms) AS atMs FROM events_log").get();
const deps = { clock: manualClock(last.atMs + 1), ids: systemIDs, log: console.error };
const key = openRootKeyRing(process.env.FOLDER + "/root.key");
const store = await openInlineStore(path, deps);
const threadUpgrade = await store.withReadTransaction(readNeedsThreadUpgrade);
const installation = await openInstallation(store, { ...key, ...deps, roles: NIXIE_ROLES });
const nixie = buildNixie(installation.actors, { ...deps, threadUpgrade, homeZone: "UTC" });
const started = await startManualHost(installation, nixie.plan, "held");
await started.host.stop({ graceMs: 0 });
await nixie.built.search.close();
await store.close();
db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
db.exec("VACUUM");
db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
const bytes = await Bun.file(path).bytes();
await Bun.write(process.env.FOLDER + "/store.db.gz", Bun.gzipSync(bytes, { level: 9 }));
console.log(threadUpgrade);
process.exit(0);'
```
