import { DatabaseError, readQueryRows } from '@heynixie/db/database';
import { sql } from 'kysely';
import { z } from 'zod';
import type { DataStorage } from '../utils/data-storage';

const integritySchema = z.object({ integrity_check: z.string() });

export async function readIntegrityProblems(
  storage: DataStorage,
  path: string,
): Promise<readonly string[]> {
  const db = storage.startDatabase(path, { readonly: true });

  try {
    const rows = await readQueryRows(sql`pragma integrity_check`, db, integritySchema);

    return rows.map((row) => row.integrity_check).filter((line) => line !== 'ok');
  } catch (error) {
    if (!(error instanceof DatabaseError)) {
      throw error;
    }

    return [error.message];
  } finally {
    await db.destroy();
  }
}
