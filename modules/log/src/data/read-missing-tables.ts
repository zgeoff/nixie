import { readQueryRows } from '@heynixie/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { DataStorage } from '../utils/data-storage';
import type { DataFile } from './data-files';

// An empty or truncated file passes the integrity check as an empty database, and a server that
// starts on an empty keys.db creates its table again, which loses the key of every restored record.
const requiredTables: Readonly<Record<DataFile, readonly string[]>> = {
  'nixie.db': ['schema_version', 'records', 'memory_versions', 'memory_item_keys'],
  'keys.db': ['record_keys'],
};

const tableSchema = z.object({ name: z.string() });

export async function readMissingTables(
  storage: DataStorage,
  path: string,
  file: DataFile,
): Promise<readonly string[]> {
  const db = storage.startDatabase(path, { readonly: true });

  try {
    const rows = await readQueryRows(
      sql`select name from sqlite_schema where type = 'table'`,
      db,
      tableSchema,
    );

    const tables = new Set(rows.map((row) => row.name));

    return requiredTables[file].filter((table) => !tables.has(table));
  } finally {
    await db.destroy();
  }
}
