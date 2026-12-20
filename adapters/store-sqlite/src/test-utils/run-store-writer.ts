import type { Store } from '@heynixie/storage';
import { demoOwner, seedItems } from '@heynixie/storage/test-utils';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { writeStoreCopy } from '../write-store-copy.ts';

// A writer process for the store's tests; each mode prints one line. `crash` commits a row and dies,
// `hold` keeps the store open until killed, `open` ends on its own, so a worker left running shows
// as a process that never exits, and `copy` copies the store into <path>.copy.
const [path, mode] = process.argv.slice(2);

if (
  path === undefined ||
  (mode !== 'crash' && mode !== 'hold' && mode !== 'open' && mode !== 'copy')
) {
  throw new Error('usage: run-store-writer.ts <path> crash|hold|open|copy');
}

const opened = await openSqliteStore(path, {
  onCommitHookError: (error) => {
    throw error;
  },
});

if (opened.kind !== 'opened') {
  process.stdout.write(`${opened.kind}\n`);

  process.exitCode = 1;
} else if (mode === 'open') {
  process.stdout.write('opened\n');

  await opened.store.close();
} else if (mode === 'copy') {
  await opened.store.runMigrations([demoOwner], 0);

  await writeStoreCopy(opened.store, {
    folder: `${path}.copy`,
    copyID: 'copy',
    takenAtMs: 0,
    apart: ['demo_blobs'],
    seqFrom: { table: 'demo_counters', column: 'total' },
    lineID: 'copy-line',
  });

  process.stdout.write('copied\n');

  await opened.store.close();
} else {
  await runWriter(opened.store, mode);
}

async function runWriter(store: Store, writerMode: 'crash' | 'hold'): Promise<void> {
  if (writerMode === 'crash') {
    await store.runMigrations([demoOwner], 0);

    await store.withWriteTransaction(async (tx) => {
      await seedItems(demoOwner.toTables(tx), {
        id: 'item-1',
        label: 'committed before the crash',
      });
    });

    process.stdout.write('committed\n');
    process.kill(process.pid, 'SIGKILL');
  }

  // bun:sqlite closes a connection once nothing references it, which drops the writer lock. The
  // interval keeps the store referenced, and a full collection after this module has run makes a
  // lost reference fail the tests that need the lock held.
  setInterval(() => {
    void store;
  }, 60_000);

  setTimeout(() => {
    Bun.gc(true);
    process.stdout.write('holding\n');
  }, 0);
}
