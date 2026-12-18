import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { FILE_KINDS, FILE_SUBJECT_TYPE } from '../constants.ts';
import type { FileInfo, FilesScope } from '../types.ts';
import type { HeldFile, HeldFiles } from './create-held-files.ts';

export interface Keeping {
  readonly fileID: string;
  readonly held: HeldFile;
  readonly feature: string;
  readonly copies: readonly SubjectRef[];
  readonly threadIDs: readonly string[];
}

// Returns null when the staged file has gone meanwhile. Both writers of its row run one at a time, so
// a file is kept or removed, never both.
export async function writeKept(
  tx: WriteTx<FilesScope>,
  heldFiles: HeldFiles,
  keeping: Keeping,
): Promise<FileInfo | null> {
  const held = keeping.held;

  const row = await tx.db
    .selectFrom('files_files')
    .select('state')
    .where('file_id', '=', keeping.fileID)
    .executeTakeFirst();

  if (row?.state !== 'staged') {
    return null;
  }

  await tx.append({
    kind: FILE_KINDS.kept,
    subject: { type: FILE_SUBJECT_TYPE, id: keeping.fileID },
    references: keeping.copies.map((target) => ({ role: 'copies', target })),
    clear: {
      feature: keeping.feature,
      mediaType: held.mediaType,
      bytes: held.bytes,
      threadIDs: [...new Set(keeping.threadIDs)],
    },
    payload: { name: held.name, key: held.key.toBase64(), durationMs: held.durationMs },
  });

  // Only now: a transaction that rolls back leaves the file staged, to be kept by the next try.
  tx.afterCommit(() => {
    heldFiles.delete(keeping.fileID);
  });

  return {
    id: keeping.fileID,
    name: held.name,
    mediaType: held.mediaType,
    bytes: held.bytes,
    durationMs: held.durationMs,
  };
}
