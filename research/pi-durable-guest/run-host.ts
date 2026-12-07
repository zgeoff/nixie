import { join } from 'node:path';
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';
import { openBunSqliteDatabase } from './open-bun-sqlite-database.ts';
import { serveStorage } from './serve-storage.ts';

// The host process of the spike: it owns the database file, keeps the library's tables under the
// `pi_` prefix, and copies each new entry into its own `events` table inside the same transaction
// that stored the entry.
const folder = process.argv[2];

if (folder === undefined) {
  throw new Error('pass the folder that holds the store');
}

let hasEntriesTable = false;

const database = openBunSqliteDatabase(join(folder, 'store.db'), {
  beforeCommit: async (transaction) => {
    if (!hasEntriesTable) {
      const table = await transaction.get(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'pi_entries'",
      );
      hasEntriesTable = table !== undefined;
    }

    if (hasEntriesTable) {
      await transaction.run(
        `INSERT INTO events (entry_id, conversation_id, record)
         SELECT id, conversation_id, record FROM pi_entries
         WHERE id > coalesce((SELECT max(entry_id) FROM events), 0)
         ORDER BY id`,
      );
    }
  },
});

await database.exec(
  `CREATE TABLE IF NOT EXISTS events (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     entry_id INTEGER NOT NULL UNIQUE,
     conversation_id INTEGER NOT NULL,
     record TEXT NOT NULL
   ) STRICT`,
);

const storage = await SqliteStorage.open(database, { prefix: 'pi_' });
await serveStorage(storage, join(folder, 'store.sock'));
console.log('ready');
