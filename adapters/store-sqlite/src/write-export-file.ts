import { Database } from 'bun:sqlite';
import { lstatSync, unlinkSync } from 'node:fs';
import { link, lstat, open, rm } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface ExportFileRequest {
  readonly path: string;
  readonly table: string;

  // The first column is the table's primary key.
  readonly columns: readonly { readonly name: string; readonly type: 'integer' | 'text' }[];
  readonly rows: AsyncIterable<readonly (string | number | null)[]>;

  // Once it aborts, no file stays.
  readonly signal: AbortSignal;
}

// How the .partial file is made: open from node:fs/promises, or its stand-in.
export type CreateNewFile = (
  path: string,
  flags: 'wx',
  mode: number,
) => Promise<Pick<FileHandle, 'chmod' | 'close'>>;

export type ExportFileResult =
  // The remove takes the file away before it returns, for a caller whose own work then fails. It
  // leaves a file that someone changed or put there since.
  | { readonly kind: 'written'; readonly remove: () => void }

  // Something is at the path, or at the .partial name beside it.
  | { readonly kind: 'path-exists'; readonly path: string }
  | { readonly kind: 'unwritable'; readonly detail: string };

// Writes the rows into a new SQLite file that only the user running nixie can read. It builds the
// file as <path>.partial, then links it to its final name, which fails on an existing file or link. A
// failure or an abort leaves neither name. An error from the rows is thrown as it is.
export async function writeExportFile(
  request: ExportFileRequest,
  createNewFile: CreateNewFile = open,
): Promise<ExportFileResult> {
  const partial = `${request.path}.partial`;

  try {
    const isTaken = await probeTaken(request.path);

    if (isTaken) {
      return { kind: 'path-exists', path: request.path };
    }

    await createOwnerOnlyFile(partial, createNewFile);
  } catch (error) {
    return hasCode(error, 'EEXIST')
      ? { kind: 'path-exists', path: partial }
      : { kind: 'unwritable', detail: String(error) };
  }

  const placed = { isLinked: false };

  try {
    await writeRows(partial, request);
    await syncPath(partial);

    request.signal.throwIfAborted();

    await runWrite(() => link(partial, request.path));

    placed.isLinked = true;

    await rm(partial);
    await syncPath(dirname(request.path));

    request.signal.throwIfAborted();

    return { kind: 'written', remove: makeRemove(request.path) };
  } catch (error) {
    await rm(partial, { force: true });

    if (placed.isLinked) {
      await rm(request.path, { force: true });
    }

    if (!(error instanceof UnwritableError)) {
      throw error;
    }

    return hasCode(error.cause, 'EEXIST')
      ? { kind: 'path-exists', path: request.path }
      : { kind: 'unwritable', detail: String(error.cause) };
  }
}

// A link counts whatever it points at, so one that points at nothing is taken too.
async function probeTaken(path: string): Promise<boolean> {
  try {
    await lstat(path);

    return true;
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      return false;
    }

    throw error;
  }
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

// The umask masks a mode given at creation, so the mode is set again.
async function createOwnerOnlyFile(path: string, createNewFile: CreateNewFile): Promise<void> {
  const file = await createNewFile(path, 'wx', 0o600);

  try {
    try {
      await file.chmod(0o600);
    } finally {
      await file.close();
    }
  } catch (error) {
    await rm(path, { force: true });

    throw error;
  }
}

async function writeRows(path: string, request: ExportFileRequest): Promise<void> {
  const db = await runWrite(() => new Database(path, { readwrite: true, create: false }));

  try {
    const insert = await runWrite(() => {
      // A journal on disk would be a second file in clear text beside this one. SQLite as Bun builds
      // it ignores off, so the journal goes in memory.
      db.run('pragma journal_mode = memory');
      db.run('pragma synchronous = off');

      const columns = request.columns.map(
        (column, index) =>
          `${formatName(column.name)} ${column.type}${index === 0 ? ' primary key' : ''}`,
      );

      db.run(`create table ${formatName(request.table)} (${columns.join(', ')}) strict`);
      db.run('begin');

      return db.prepare(
        `insert into ${formatName(request.table)} values (${request.columns.map(() => '?').join(', ')})`,
      );
    });

    for await (const row of request.rows) {
      await runWrite(() => insert.run(...row));
    }

    await runWrite(() => db.run('commit'));
  } finally {
    db.close();
  }
}

// Marks a failure of the file itself, so an error from the rows is never taken for one.
class UnwritableError extends Error {
  constructor(cause: unknown) {
    super('the export file could not be written', { cause });

    this.name = 'UnwritableError';
  }
}

async function runWrite<T>(write: () => T | Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    throw new UnwritableError(error);
  }
}

function formatName(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

async function syncPath(path: string): Promise<void> {
  await runWrite(async () => {
    const handle = await open(path, 'r');

    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  });
}

function makeRemove(path: string): () => void {
  const written = readIdentity(path);

  return () => {
    try {
      if (readIdentity(path) === written) {
        unlinkSync(path);
      }
    } catch {
      // The file is gone or its folder is closed, and a throw in a stop's listener would end nixie.
    }
  };
}

// The write time is part of it, because a disk gives a removed file's number to a new file.
function readIdentity(path: string): string {
  const stats = lstatSync(path, { bigint: true });

  return [stats.dev, stats.ino, stats.mtimeNs].join('/');
}
