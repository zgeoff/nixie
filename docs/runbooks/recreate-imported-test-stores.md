# Recreate the imported test stores

The test stores live in
[the imported fixtures folder](../../apps/nixie/src/test-utils/fixtures/imported/).

At commit `d1cedbd358a99ae9d4e0e94eacd32cab72e14921`, the retired importer wrote these two SQLite
stores from the synthetic journey fixtures. Both use 32 zero bytes as the test root key. `empty`
keeps the original actor IDs and starter rules. `journey` holds invented garden records and two
stand-in accounts so a task can distinguish them. Check `reachable.json` for what the test can read
and which erased texts must stay absent.

The same importer wrote `combined` and the sealed files in `files/` from synthetic test records. Its
passkey belongs to the test authenticator at `nixie.example`. The authenticator builds its signing
key from repeated bytes. The store holds only the passkey's public half.

The fixtures share the schema of both v2 releases at the time of the move, `v0.185.0` and
`v0.185.1`. The tests check startup and access to imported history. Keep the original schema so each
test also runs any later migrations on its own copy.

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

4. Copy only the two gzip files to the imported fixtures folder.
5. Each store has its own actor IDs. In `copy-imported-journey-store.test.ts`, use the `empty` rows
   for `ownerID`, `hostID`, `signInID` and `screenID` (roles `owner`, `host`, `sign-in` and
   `screen`). Keep the imported rule bodies even if new installations ship different rules. In
   `read-journey-store-origin.test.ts`, use the same `empty` owner ID for `ownerID`.
6. In `copy-imported-journey-store.test.ts`, set `actorID` in the expected `retired` change to the
   `journey` store’s `owner` ID.
7. From the current repo root, run
   `bun run test apps/nixie/src/test-utils/copy-imported-journey-store.test.ts apps/nixie/src/test-utils/read-journey-store-origin.test.ts`.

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

4. Before starting nixie, query the database at the printed path. The current schema drops the link
   between a code run and its outputs.

```sql
SELECT short_id, run_id
FROM events_short_ids JOIN code_outputs ON file_id = subject_id
WHERE subject_type = 'files.file' AND short_id IN ('meterraw01', 'meterlog01');

SELECT short_id
FROM events_short_ids JOIN files_files ON file_id = subject_id
WHERE subject_type = 'files.file' AND feature = 'images' AND media_type = 'image/png';
```

5. Check that both meter files share one code run and the second query finds one photo. In
   `start-imported-history.test.ts`, compare the code run ID and the photo's short ID with those in
   the test that forgets the code run. Update either ID that changed.
6. In the imported fixtures folder, replace `combined.db.gz` and replace `files/` with the generated
   `v2-files/` folder. The store names the files by their generated IDs.
7. From the current repo root, run
   `bun run test apps/nixie/src/test-utils/start-imported-history.test.ts`.
