import { readQueryRows, startDatabase } from '@heynixie/db/database';
import { getDataFilePath } from '@heynixie/log/storage';
import { sql } from 'kysely';
import { z } from 'zod';

export interface TestTriggerRows {
  // each schedule definition's hash, null once retired
  readonly definitions: ReadonlyMap<string, string | null>;
  readonly keys: readonly string[];
  readonly versions: readonly string[];
  readonly keyCount: number;

  // the tables nixie.db holds
  readonly tables: readonly string[];
}

// The rows of a stopped folder that the seeds in this folder change.
export async function readTestTriggerRows(dataDir: string): Promise<TestTriggerRows> {
  const db = startDatabase(getDataFilePath(dataDir, 'nixie.db'));
  const keyStore = startDatabase(getDataFilePath(dataDir, 'keys.db'));

  try {
    const definitions = await readQueryRows(
      sql`select definition_id, definition_hash from trigger_definitions`,
      db,
      z.object({ definition_id: z.string(), definition_hash: z.string().nullable() }),
    );

    const keys = await readQueryRows(
      sql`select source_key from trigger_keys`,
      db,
      z.object({ source_key: z.string() }),
    );

    const versions = await readQueryRows(
      sql`select reminder_hash from reminder_versions`,
      db,
      z.object({ reminder_hash: z.string() }),
    );

    const tables = await readQueryRows(
      sql`select name from sqlite_master where type = 'table'`,
      db,
      z.object({ name: z.string() }),
    );

    const [count] = await readQueryRows(
      sql`select count(*) as count from record_keys`,
      keyStore,
      z.object({ count: z.number() }),
    );

    return {
      definitions: new Map(definitions.map((row) => [row.definition_id, row.definition_hash])),
      keys: keys.map((row) => row.source_key),
      versions: versions.map((row) => row.reminder_hash),
      keyCount: count?.count ?? 0,
      tables: tables.map((row) => row.name),
    };
  } finally {
    await Promise.all([db.destroy(), keyStore.destroy()]);
  }
}
