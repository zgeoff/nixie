import type { PartReport } from '@heynixie/kernel';
import { Kysely, sql } from 'kysely';
import { z } from 'zod';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';

const checkedRow = z.object({ quick_check: z.string() });
const checkedRows = z.array(checkedRow);

// Reads every page of a store that may be open, over a connection and a thread of its own, so the
// store's reads and writes go on meanwhile. It throws when the file can't be read.
export async function readStoreDamage(dataPath: string): Promise<PartReport> {
  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(dataPath, { readonly: true }),
  });

  try {
    // Unlike integrity_check, it matches no index against its table, which took over eight times as
    // long on a store of 350 MB.
    const checked = await sql`pragma quick_check`.execute(db);

    const count = checkedRows.parse(checked.rows).filter((row) => row.quick_check !== 'ok').length;

    return count === 0
      ? { isReady: true }
      : {
          isReady: false,
          reason: `the integrity check found ${String(count)} ${count === 1 ? 'problem' : 'problems'}`,
        };
  } catch (error) {
    // The read of a table stops at its damaged page, where the read of an index gives rows.
    if (isDamageError(error)) {
      return {
        isReady: false,
        reason: 'the integrity check found damage that it could not read past',
      };
    }

    throw error;
  } finally {
    await db.destroy();
  }
}
