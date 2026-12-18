import type { WriteTx } from '@heynixie/kernel';
import { BYTES_SUBJECT_TYPE, FILES_SERVICE, FILE_KINDS } from '../constants.ts';
import { probeCanOpen } from '../state/probe-can-open.ts';
import type { OpenRules } from '../state/probe-can-open.ts';
import type { FilesScope, GiveRequest } from '../types.ts';
import type { HeldFiles } from './create-held-files.ts';
import { isOwnUpload } from './is-own-upload.ts';
import { writeKept } from './write-kept.ts';

// Opens each file to the thread that gets the message. A fresh upload becomes a file here, held by
// the message. Every file is checked before any is given.
export async function writeGiven(
  tx: WriteTx<FilesScope>,
  heldFiles: HeldFiles,
  openRules: OpenRules,
  request: GiveRequest,
): Promise<string | null> {
  const fileIDs = [...new Set(request.fileIDs)];
  const from = request.from;

  const uploads = new Set<string>();

  for (const fileID of fileIDs) {
    const held = heldFiles.get(fileID);

    if (held !== undefined && from.kind === 'action' && isOwnUpload(held, from.action)) {
      uploads.add(fileID);
      continue;
    }

    const row = await tx.db
      .selectFrom('files_files')
      .select('state')
      .where('file_id', '=', fileID)
      .executeTakeFirst();

    if (row?.state !== 'kept' || !(await probeCanOpen(tx, openRules, fileID, from))) {
      return fileID;
    }
  }

  for (const fileID of fileIDs) {
    const held = heldFiles.get(fileID);

    if (uploads.has(fileID) && held !== undefined) {
      const kept = await writeKept(tx, heldFiles, {
        fileID,
        held,
        feature: FILES_SERVICE,
        copies: [request.message],
        threadIDs: [request.threadID],
      });

      if (kept === null) {
        return fileID;
      }

      continue;
    }

    if (
      !(await probeCanOpen(tx, openRules, fileID, { kind: 'thread', threadID: request.threadID }))
    ) {
      await tx.append({
        kind: FILE_KINDS.opened,
        subject: { type: BYTES_SUBJECT_TYPE, id: fileID },
        clear: { threadID: request.threadID },
      });
    }
  }

  return null;
}
