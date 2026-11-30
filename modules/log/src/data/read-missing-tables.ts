import { readQueryRows } from '@heynixie/db/database';
import { sql } from 'kysely';
import { z } from 'zod';
import type { DataStorage } from '../utils/data-storage';

const tableSchema = z.object({ name: z.string() });

// An empty or truncated file passes the integrity check as an empty database, and a server that
// starts on an empty keys.db creates its table again, which loses the key of every restored record.
export async function readMissingTables(
  storage: DataStorage,
  path: string,
  requiredTables: readonly string[],
): Promise<readonly string[]> {
  const db = storage.startDatabase(path, { readonly: true });

  try {
    const rows = await readQueryRows(
      sql`select name from sqlite_schema where type = 'table'`,
      db,
      tableSchema,
    );

    const tables = new Set(rows.map((row) => row.name));

    return requiredTables.filter((table) => !tables.has(table));
  } finally {
    await db.destroy();
  }
}
