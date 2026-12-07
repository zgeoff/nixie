import { join } from 'node:path';
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';
import { CompiledQuery } from '../../modules/log/node_modules/kysely';
import { startWriter } from '../../modules/log/src/writer/start-writer.ts';
import { openWriterDatabase } from './open-writer-database.ts';
import { serveStorage } from './serve-storage.ts';

// The host process of the spike: it starts nixie's writer on the folder, keeps the library's
// tables in `nixie.db` under the `pi_` prefix, and copies each new entry into its own
// `spike_events` table inside the write transaction that stored the entry. The copy reads entries
// above the highest ID it holds, which is enough for one conversation whose IDs only grow.
const folder = process.argv[2];

if (folder === undefined) {
  throw new Error('pass the folder that holds the store');
}

const writer = await startWriter({ dataDir: folder });
let hasEntriesTable = false;

const database = openWriterDatabase(writer, {
  beforeCommit: async (tx) => {
    if (!hasEntriesTable) {
      const tables = await tx.executeQuery(
        CompiledQuery.raw("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'pi_entries'"),
      );
      hasEntriesTable = tables.rows.length > 0;
    }

    if (hasEntriesTable) {
      await tx.executeQuery(
        CompiledQuery.raw(
          `INSERT INTO spike_events (entry_id, conversation_id, record)
           SELECT id, conversation_id, record FROM pi_entries
           WHERE id > coalesce((SELECT max(entry_id) FROM spike_events), 0)
           ORDER BY id`,
        ),
      );
    }
  },
});

await database.exec(
  `CREATE TABLE IF NOT EXISTS spike_events (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     entry_id INTEGER NOT NULL UNIQUE,
     conversation_id INTEGER NOT NULL,
     record TEXT NOT NULL
   ) STRICT`,
);

const storage = await SqliteStorage.open(database, { prefix: 'pi_' });
await serveStorage(storage, join(folder, 'store.sock'));
console.log('ready');
