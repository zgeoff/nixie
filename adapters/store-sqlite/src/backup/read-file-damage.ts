import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { Kysely, sql } from 'kysely';
import { z } from 'zod';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { toSnapshotURL } from '../sqlite/to-snapshot-url.ts';
import { isSystemError } from './is-system-error.ts';

const checkedRow = z.object({ integrity_check: z.string() });
const checkedRows = z.array(checkedRow);
const sizeRow = z.tuple([z.object({ bytes: z.number() })]);

export type FileDamage =
  | { readonly kind: 'damaged'; readonly reason: string }

  // Nobody knows whether the file is whole, such as when this user may not open it.
  | { readonly kind: 'unreadable'; readonly reason: string };

// What is wrong with the database in the file, or null when SQLite reads it whole. It stops at the
// first problem, because one is enough to refuse the file.
export async function readFileDamage(path: string): Promise<FileDamage | null> {
  let fileBytes: number;

  try {
    // SQLite says only that it can't open a file, and the file system says why.
    accessSync(path, constants.R_OK);

    fileBytes = statSync(path).size;

    const file = realpathSync(path);

    if (
      ['-wal', '-journal'].some(
        (suffix) => (statSync(file + suffix, { throwIfNoEntry: false })?.size ?? 0) > 0,
      )
    ) {
      return {
        kind: 'unreadable',
        reason: 'a separate log may hold later writes. Use a closed backup',
      };
    }
  } catch (error) {
    if (isSystemError(error)) {
      return { kind: 'unreadable', reason: error.message };
    }

    throw error;
  }

  // SQLite reads an empty file as a whole database with no tables.
  if (fileBytes === 0) {
    return { kind: 'damaged', reason: 'the file is empty' };
  }

  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(toSnapshotURL(path), { readonly: true, fileURLs: true }),
  });

  try {
    const sized =
      await sql`select page_count * page_size as bytes from pragma_page_count, pragma_page_size`.execute(
        db,
      );

    const [{ bytes }] = sizeRow.parse(sized.rows);

    // SQLite reads bytes that are missing from the last page as zeros, and its check then finds nothing.
    if (bytes !== fileBytes) {
      return {
        kind: 'damaged',
        reason: `the file has ${String(fileBytes)} bytes, and its pages take ${String(bytes)}`,
      };
    }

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
