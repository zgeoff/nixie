import { Database, constants } from 'bun:sqlite';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import { z } from 'zod';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isSystemError } from './is-system-error.ts';
import type { readEveryByte } from './read-every-byte.ts';
import { readLengthIssue } from './read-length-issue.ts';

// Why the file in place cannot safely be replaced, or null when it can. It changes nothing in the file
// or its log, because an open for writing turns an empty file into a new database. It leaves a
// store that this user may not read, or that another program locks, for the open to report.
export async function readStoreIssue(
  storePath: string,
  readBytes: typeof readEveryByte,
): Promise<string | null> {
  const logPath = `${storePath}-wal`;
  const hasLog = existsSync(logPath);

  try {
    await readBytes(storePath);

    if (hasLog) {
      await readBytes(logPath);
    }
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }

    return isForbidden(error) ? null : error.message;
  }

  if (statSync(storePath).size === 0) {
    return 'the file is empty';
  }

  // A log that holds writes may hold the pages that the file lacks, as a kill part way through
  // moving them leaves it. A file that is too long can still be replaced.
  if (!hasLog || statSync(logPath).size === 0) {
    const lengthIssue = readLengthIssue(storePath);

    if (lengthIssue?.kind === 'short') {
      return lengthIssue.reason;
    }
  }

  return readTablesIssue(storePath, hasLog);
}

function isForbidden(error: Error): boolean {
  return 'code' in error && (error.code === 'EACCES' || error.code === 'EPERM');
}

function readTablesIssue(storePath: string, hasLog: boolean): string | null {
  try {
    const names = readTableNames(storePath, hasLog);
    const missing = [LOG_SEQ.table, ...KEY_TABLES].filter((name) => !names.has(name));

    return missing.length === 0 ? null : `it holds no ${missing.join(' or ')} table`;
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }

    const code = 'code' in error ? String(error.code) : undefined;

    return isDamageError(new DatabaseError(error.message, code)) ? error.message : null;
  }
}

const tableRow = z.object({ name: z.string() });
const tableRows = z.array(tableRow);

// A plain read makes a log and its index beside a store that has none. As an immutable file, the
// store is read without them, and what is in a log that is there would be missed.
function readTableNames(storePath: string, hasLog: boolean): ReadonlySet<string> {
  const db = hasLog
    ? new Database(storePath, { readonly: true })
    : new Database(
        `${pathToFileURL(storePath).href}?immutable=1`,
        constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI,
      );

  try {
    const rows = tableRows.parse(
      db.query("select name from sqlite_schema where type = 'table'").all(),
    );

    return new Set(rows.map((row) => row.name));
  } finally {
    db.close();
  }
}
