import { statSync } from 'node:fs';
import { Kysely, sql } from 'kysely';
import { z } from 'zod';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';
import { DatabaseError } from '../sqlite/database-error.ts';

const checkedRow = z.object({ integrity_check: z.string() });
const checkedRows = z.array(checkedRow);

// What is wrong with the database in the file, or null when SQLite reads it whole. It stops at the
// first problem, because one is enough to refuse the file.
export async function readFileDamage(path: string): Promise<string | null> {
  // SQLite reads an empty file as a whole database with no tables.
  const info = statSync(path, { throwIfNoEntry: false });

  if (info?.size === 0) {
    return 'the file is empty';
  }

  const db = new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(path, { readonly: true }) });

  try {
    const checked = await sql`pragma integrity_check(1)`.execute(db);

    const problem = checkedRows
      .parse(checked.rows)
      .map((row) => row.integrity_check)
      .find((line) => line !== 'ok');

    return problem === undefined ? null : problem.replaceAll(/\s+/gu, ' ').trim();
  } catch (error) {
    if (error instanceof DatabaseError) {
      return error.message;
    }

    throw error;
  } finally {
    await db.destroy();
  }
}
