# Starting a store after the move

These are the two SQLite stores the retired importer wrote from the synthetic journey fixtures at
`d1cedbd358a99ae9d4e0e94eacd32cab72e14921`. Both use 32 zero bytes as the test root key. `empty`
keeps the original actor IDs and starter rules. `journey` holds invented garden records and two
stand-in accounts so a task can distinguish them. `reachable.json` lists what the test can read and
which erased texts must stay absent.

Keep the original schema when nixie changes. Each test starts a copy so an upgrade runs just as it
would on an existing installation.

## Recreate a lost fixture

1. In a disposable worktree at the commit above, run `bun install --frozen-lockfile`.
2. In `apps/nixie/src/test-utils/write-imported-journey-store.ts`, pass `new Uint8Array(32)` to the
   write of the test root key in place of the random bytes.
3. From `apps/nixie/src/test-utils`, run the command below. The helper runs the old CLI against both
   test sources and checks that the database files stand alone.

```sh
bun -e '
import { copyImportedJourneyStore } from "./copy-imported-journey-store.ts";
for (const variant of ["empty", "journey"]) {
  const { store, report } = await copyImportedJourneyStore(".", variant);
  const bytes = await Bun.file(store.dataPath).bytes();
  await Bun.write(variant + ".db.gz", Bun.gzipSync(bytes));
  if (variant === "empty") console.log(report.manifest.actors.find(a => a.role === "owner").id);
}'
```

4. Copy only the two gzip files here. Each import creates new IDs, so set `ownerID` in
   `copy-imported-journey-store.test.ts` to the printed ID. From the current repo root, run
   `bun run test apps/nixie/src/test-utils/copy-imported-journey-store.test.ts`.
