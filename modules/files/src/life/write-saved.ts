import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { FILE_KINDS, FILE_SUBJECT_TYPE } from '../constants.ts';
import type { FileInfo, FilesScope } from '../types.ts';
import type { HeldFile, HeldFiles } from './create-held-files.ts';

export interface Saving {
  readonly fileID: string;
  readonly held: HeldFile;
  readonly feature: string;
  readonly madeWith: SubjectRef | undefined;
  readonly threadIDs: readonly string[];
  readonly isShared?: true | undefined;
  readonly isListed?: false | undefined;
}

// Returns null when the staged file has gone meanwhile. Both writers of its row run one at a time, so
// a file is saved or removed, never both.
export async function writeSaved(
  tx: WriteTx<FilesScope>,
  heldFiles: HeldFiles,
  saving: Saving,
): Promise<FileInfo | null> {
  const held = saving.held;

  const row = await tx.db
    .selectFrom('files_files')
    .select('state')
    .where('file_id', '=', saving.fileID)
    .executeTakeFirst();

  if (row?.state !== 'staged') {
    return null;
  }

  await tx.append({
    kind: FILE_KINDS.saved,
    subject: { type: FILE_SUBJECT_TYPE, id: saving.fileID },
    references:
      saving.madeWith === undefined ? [] : [{ role: 'made-with', target: saving.madeWith }],
    clear: {
      feature: saving.feature,
      mediaType: held.mediaType,
      ruleType: held.ruleType,
      bytes: held.bytes,
      threadIDs: [...new Set(saving.threadIDs)],
      ...(saving.isShared === true ? { isShared: true } : {}),
      ...(saving.isListed === false ? { isListed: false } : {}),
    },
    payload: {
      name: held.name,
      key: held.key.toBase64(),
      durationMs: held.durationMs,
      ...(held.action === null ? {} : { makerActorID: held.action.actor.id }),
    },
  });

  // Only now: a transaction that rolls back leaves the file staged, for the next try to save.
  tx.afterCommit(() => {
    heldFiles.delete(saving.fileID);
  });

  return {
    id: saving.fileID,
    name: held.name,
    mediaType: held.mediaType,
    bytes: held.bytes,
    durationMs: held.durationMs,
  };
}
