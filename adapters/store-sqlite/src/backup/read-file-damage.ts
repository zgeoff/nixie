import { accessSync, constants, statSync } from 'node:fs';
import { Kysely, sql } from 'kysely';
import { z } from 'zod';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isSystemError } from './is-system-error.ts';
import { readLengthIssue } from './read-length-issue.ts';

const checkedRow = z.object({ integrity_check: z.string() });
const checkedRows = z.array(checkedRow);

export type FileDamage =
  | { readonly kind: 'damaged'; readonly reason: string }

  // Nobody knows whether the file is whole, such as when this user may not open it.
  | { readonly kind: 'unreadable'; readonly reason: string };

// What is wrong with the database in the file, or null when SQLite reads it whole. It stops at the
// first problem, because one is enough to refuse the file.
export async function readFileDamage(path: string): Promise<FileDamage | null> {
  try {
    // SQLite says only that it can't open a file, and the file system says why.
    accessSync(path, constants.R_OK);

    // SQLite reads an empty file as a whole database with no tables.
    if (statSync(path).size === 0) {
      return { kind: 'damaged', reason: 'the file is empty' };
    }

    const lengthIssue = readLengthIssue(path);

    if (lengthIssue !== null) {
      return { kind: 'damaged', reason: lengthIssue.reason };
    }
  } catch (error) {
    if (isSystemError(error)) {
      return { kind: 'unreadable', reason: error.message };
    }

    throw error;
  }

  const db = new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(path, { readonly: true }) });

  try {
    const checked = await sql`pragma integrity_check(1)`.execute(db);

    const problem = checkedRows
      .parse(checked.rows)
      .map((row) => row.integrity_check)
      .find((line) => line !== 'ok');

    return problem === undefined
      ? null
      : { kind: 'damaged', reason: problem.replaceAll(/\s+/gu, ' ').trim() };
  } catch (error) {
    if (error instanceof DatabaseError) {
      return { kind: isDamageError(error) ? 'damaged' : 'unreadable', reason: error.message };
    }

    throw error;
  } finally {
    await db.destroy();
  }
}
