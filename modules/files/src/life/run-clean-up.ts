import { RESTORED_REASON } from '@heynixie/kernel';
import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { BYTES_SUBJECT_TYPE, FILE_KINDS } from '../constants.ts';
import type { FileStorage, FilesScope } from '../types.ts';
import type { HeldFiles } from './create-held-files.ts';

export interface CleanUpDeps {
  readonly storage: FileStorage;
  readonly heldFiles: HeldFiles;
  readonly nowMs: number;
  readonly read: <T>(work: (tx: ReadTx<FilesScope>) => Promise<T>) => Promise<T>;
  readonly write: <T>(work: (tx: WriteTx<FilesScope>) => Promise<T>) => Promise<T>;
}

// How long a staged file waits for the transaction that keeps it.
export const STAGED_MS = 60 * 60 * 1000;

// Removes the bytes of files that were forgotten, and of staged files nobody kept. It works from
// nixie's own notes, and never asks the storage what it holds. Returns when the next staged file has
// waited long enough.
export async function runCleanUp(deps: CleanUpDeps): Promise<number | null> {
  await writeLeftToOriginal(deps);

  const rows = await deps.read((tx) =>
    tx.db
      .selectFrom('files_files')
      .select(['file_id', 'state', 'staged_at_ms'])
      .where('state', '<>', 'kept')
      .execute(),
  );

  const failures: unknown[] = [];
  const waitingAtMs: number[] = [];

  for (const row of rows) {
    const waitsUntilMs = row.staged_at_ms + STAGED_MS;
    const isWaiting = deps.heldFiles.has(row.file_id) && deps.nowMs < waitsUntilMs;

    if (row.state === 'staged' && isWaiting) {
      waitingAtMs.push(waitsUntilMs);
      continue;
    }

    // The drop commits before the bytes go, so a transaction that keeps the file can't come between.
    if (row.state === 'staged') {
      const isDropped = await writeDropped(deps, row.file_id);

      if (!isDropped) {
        continue;
      }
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

// A store that came from a copy may note a staged file that the original kept after the copy was taken.
// The bytes are the original's, so only the note goes. nixie is held from such a start until the user
// lets it go on, which is how this knows.
async function writeLeftToOriginal(deps: CleanUpDeps): Promise<void> {
  const notes = await deps.read(async (tx) => {
    const holds = await tx.readHolds([]);

    return holds.some((hold) => hold.reason === RESTORED_REASON)
      ? tx.db.selectFrom('files_files').select('file_id').where('state', '=', 'staged').execute()
      : [];
  });

  const left = notes.filter((row) => !deps.heldFiles.has(row.file_id));

  if (left.length > 0) {
    await deps.write(async (tx) => {
      for (const row of left) {
        await tx.append({
          kind: FILE_KINDS.removed,
          subject: { type: BYTES_SUBJECT_TYPE, id: row.file_id },
        });
      }
    });
  }
}

async function writeDropped(deps: CleanUpDeps, fileID: string): Promise<boolean> {
  const isDropped = await deps.write(async (tx) => {
    const row = await tx.db
      .selectFrom('files_files')
      .select('state')
      .where('file_id', '=', fileID)
      .executeTakeFirst();

    if (row?.state !== 'staged') {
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
