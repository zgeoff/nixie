import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { BYTES_SUBJECT_TYPE, FILE_KINDS, STAGED_MS } from '../constants.ts';
import type { FileStorage, FilesScope } from '../types.ts';
import type { HeldFiles } from './create-held-files.ts';

export interface CleanUpDeps {
  readonly storage: FileStorage;
  readonly heldFiles: HeldFiles;

  // The staged files whose bytes are being put, which wait until the put ends.
  readonly writing: ReadonlySet<string>;
  readonly nowMs: number;

  // Aborts when nixie begins to stop. From then the bytes of no other file are removed, and the next
  // start's clean-up finds the rest.
  readonly closing: AbortSignal;
  readonly read: <T>(work: (tx: ReadTx<FilesScope>) => Promise<T>) => Promise<T>;
  readonly write: <T>(work: (tx: WriteTx<FilesScope>) => Promise<T>) => Promise<T>;
}

// Removes the bytes of files that were forgotten, and of staged files nobody saved. It works from
// nixie's own notes, and never asks the storage what it holds. Returns when the next staged file has
// waited long enough.
export async function runCleanUp(deps: CleanUpDeps): Promise<number | null> {
  await writeLeftToOriginal(deps);

  const rows = await deps.read((tx) =>
    tx.db
      .selectFrom('files_files')
      .select(['file_id', 'state', 'staged_at_ms'])
      .where('state', '<>', 'saved')
      .execute(),
  );

  const failures: unknown[] = [];
  const waitingAtMs: number[] = [];

  for (const row of rows) {
    if (deps.closing.aborted) {
      break;
    }

    const waitsUntilMs = row.staged_at_ms + STAGED_MS;
    const isWaiting = deps.heldFiles.has(row.file_id) && deps.nowMs < waitsUntilMs;

    if (row.state === 'staged' && isWaiting) {
      waitingAtMs.push(waitsUntilMs);
      continue;
    }

    // The drop commits before the bytes go, so a transaction that saves the file can't come between,
    // and a put that starts later finds no file to put to.
    if (row.state === 'staged' && !(await writeDropped(deps, row.file_id))) {
      continue;
    }

    try {
      await deps.storage.remove(row.file_id);

      await deps.write(async (tx) => {
        await tx.append({
          kind: FILE_KINDS.removed,
          subject: { type: BYTES_SUBJECT_TYPE, id: row.file_id },
        });
      });
    } catch (error) {
      failures.push(error);
    }
  }

  if (failures.length > 0) {
    throw new AggregateError(failures, `${String(failures.length)} files could not be removed`);
  }

  return waitingAtMs.length === 0 ? null : Math.min(...waitingAtMs);
}

// A store restored from a copy, which holds nixie until the user lets it go on, may note a staged
// file that the original saved after the copy was taken. Bytes outside the store are the original's,
// so only the note goes; bytes in the store are this copy's own, so they go first.
async function writeLeftToOriginal(deps: CleanUpDeps): Promise<void> {
  const notes = await deps.read(async (tx) => {
    const holds = await tx.readHolds();

    return holds.some((hold) => hold.reason.kind === 'restored')
      ? tx.db.selectFrom('files_files').select('file_id').where('state', '=', 'staged').execute()
      : [];
  });

  const left = notes.filter((row) => !deps.heldFiles.has(row.file_id));

  if (left.length === 0) {
    return;
  }

  // One left out once nixie begins to stop keeps its note, so the next start finds it.
  const ended = deps.storage.isInStore ? await removeInStore(deps, left) : left;

  await deps.write(async (tx) => {
    for (const row of ended) {
      await tx.append({
        kind: FILE_KINDS.removed,
        subject: { type: BYTES_SUBJECT_TYPE, id: row.file_id },
      });
    }
  });
}

interface NotedFile {
  readonly file_id: string;
}

// Returns the files whose bytes it removed.
async function removeInStore(
  deps: CleanUpDeps,
  rows: readonly NotedFile[],
): Promise<readonly NotedFile[]> {
  const removed: NotedFile[] = [];

  for (const row of rows) {
    if (deps.closing.aborted) {
      break;
    }

    await deps.storage.remove(row.file_id);

    removed.push(row);
  }

  return removed;
}

async function writeDropped(deps: CleanUpDeps, fileID: string): Promise<boolean> {
  const isDropped = await deps.write(async (tx) => {
    const row = await tx.db
      .selectFrom('files_files')
      .select('state')
      .where('file_id', '=', fileID)
      .executeTakeFirst();

    // A put joins the set as its own write transaction commits, so this one sees every put begun.
    if (row?.state !== 'staged' || deps.writing.has(fileID)) {
      return false;
    }

    await tx.append({
      kind: FILE_KINDS.dropped,
      subject: { type: BYTES_SUBJECT_TYPE, id: fileID },
    });

    return true;
  });

  if (isDropped) {
    deps.heldFiles.delete(fileID);
  }

  return isDropped;
}
