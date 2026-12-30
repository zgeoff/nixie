// Starts a barn host on a release with one more shed table and a later migration that kills the
// process, so the upgrade dies with an earlier migration of it run. A test starts it by its path with
// the store's path as its one argument.
import type { Migration } from '@heynixie/storage';
import { z } from 'zod';
import { startBarnHost } from './start-barn-host.ts';

const die: Migration = {
  name: 'die',
  up: async (db) => {
    const tables = await db.introspection.getTables({ withInternalKyselyTables: true });

    // The store first tries a migration on an empty database, which has no ledger. The kill waits
    // for the shed table, so the upgrade dies with that migration run and not committed.
    const names = new Set(tables.map((table) => table.name));

    if (names.has('storage_revisions') && names.has('barn_shed_0')) {
      process.kill(process.pid, 'SIGKILL');
    }
  },
};

await startBarnHost({
  path: z.string().parse(process.argv[2]),
  atMs: 2000,
  sheds: 1,
  retry: { kind: 'never' },
  post: () => Promise.resolve('posted'),
  wrap: (store) => ({
    ...store,

    // The kernel migrates its own tables first, in a call that leaves the barn out.
    runMigrations: (owners, migratedAtMs) => {
      const isBarnRun = owners.some((owner) => owner.name === 'barn');
      const dying = { name: 'zz', migrations: [die] };
      const run = isBarnRun ? [...owners, dying] : owners;

      return store.runMigrations(run, migratedAtMs);
    },
  }),
});
