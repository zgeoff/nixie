import type { WriteTx } from '@heynixie/kernel';
import { FILES_SERVICE } from '../constants.ts';
import type { FilesScope, GiveRefusal, GivenFiles, UploadRule } from '../types.ts';
import type { HeldFiles } from './create-held-files.ts';
import { isOwnUpload } from './is-own-upload.ts';
import { pickUploadRule } from './pick-upload-rule.ts';
import { writeSaved } from './write-saved.ts';

// Saves uploads with the message that names them. Check each file before saving any. A partial
// request leaves out missing files, and the count applies when an action gives the files.
export async function writeGiven(
  tx: WriteTx<FilesScope>,
  heldFiles: HeldFiles,
  uploadRules: readonly UploadRule[],
  request: GivenFiles,
): Promise<GiveRefusal | null> {
  const sureIDs = new Set(request.fileIDs);
  const fileIDs = new Set([...request.fileIDs, ...request.maybeFileIDs]);

  const from = request.from;

  const uploads = new Set<string>();
  const types = new Map<string, string>();

  for (const fileID of fileIDs) {
    const held = heldFiles.get(fileID);

    if (held !== undefined && from.kind === 'action' && isOwnUpload(held, from.action)) {
      uploads.add(fileID);
      types.set(fileID, held.ruleType);
      continue;
    }

    const row = await tx.db
      .selectFrom('files_files')
      .select(['state', 'rule_type', 'feature'])
      .where('file_id', '=', fileID)
      .executeTakeFirst();

    // A text in a field that takes a file or a text.
    if (row?.state !== 'saved' && held === undefined && !sureIDs.has(fileID)) {
      continue;
    }

    if (row?.state !== 'saved' || (from.kind === 'feature' && from.name !== row.feature)) {
      if (request.isPartial === true) {
        continue;
      }

      return { kind: 'no-file', fileID };
    }

    if (row.rule_type !== null) {
      types.set(fileID, row.rule_type);
    }
  }

  const extra = from.kind === 'action' ? findExtra(uploadRules, types) : null;

  if (extra !== null) {
    return { kind: 'too-many-files', fileID: extra };
  }

  for (const fileID of uploads) {
    const held = heldFiles.get(fileID);

    if (held !== undefined) {
      const saved = await writeSaved(tx, heldFiles, {
        fileID,
        held,
        feature: FILES_SERVICE,
        madeWith: request.message,
        threadIDs: request.threadID === null ? [] : [request.threadID],
      });

      if (saved === null) {
        return { kind: 'no-file', fileID };
      }
    }
  }

  return null;
}

// The first file past what its rule takes in one message.
function findExtra(
  uploads: readonly UploadRule[],
  types: ReadonlyMap<string, string>,
): string | null {
  for (const rule of uploads) {
    if (rule.maxPerMessage === undefined) {
      continue;
    }

    const ofRule = [...types].filter(([, type]) => pickUploadRule(uploads, type) === rule);
    const extra = ofRule[rule.maxPerMessage];

    if (extra !== undefined) {
      return extra[0];
    }
  }

  return null;
}
