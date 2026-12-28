import type { WriteTx } from '@heynixie/kernel';
import { BYTES_SUBJECT_TYPE, FILES_SERVICE, FILE_KINDS } from '../constants.ts';
import { probeCanOpen } from '../state/probe-can-open.ts';
import type { OpenRules } from '../state/probe-can-open.ts';
import type { FilesScope, GiveRefusal, GivenFiles, UploadRule } from '../types.ts';
import type { HeldFiles } from './create-held-files.ts';
import { isOwnUpload } from './is-own-upload.ts';
import { writeSaved } from './write-saved.ts';

export interface GiveRules extends OpenRules {
  readonly uploads: readonly UploadRule[];
}

// Opens each file to the thread that gets the message. A fresh upload becomes a file here, held by
// the message. Every file is checked before any is given, and only an action's message has a count. A
// partial request leaves out a file that fails the check.
export async function writeGiven(
  tx: WriteTx<FilesScope>,
  heldFiles: HeldFiles,
  giveRules: GiveRules,
  request: GivenFiles,
): Promise<GiveRefusal | null> {
  const sureIDs = new Set(request.fileIDs);
  const fileIDs = new Set([...request.fileIDs, ...request.maybeFileIDs]);

  const from = request.from;

  const uploads = new Set<string>();
  const types = new Map<string, string>();

  for (const fileID of fileIDs) {
    const held = heldFiles.get(fileID);

    if (
      held !== undefined &&
      from.kind === 'action' &&
      isOwnUpload(held, from.action, giveRules.threadType)
    ) {
      uploads.add(fileID);
      types.set(fileID, held.ruleType);
      continue;
    }

    const row = await tx.db
      .selectFrom('files_files')
      .select(['state', 'rule_type'])
      .where('file_id', '=', fileID)
      .executeTakeFirst();

    // A text in a field that takes a file or a text.
    if (row?.state !== 'saved' && held === undefined && !sureIDs.has(fileID)) {
      continue;
    }

    if (row?.state !== 'saved' || !(await probeCanOpen(tx, giveRules, fileID, from))) {
      if (request.isPartial === true) {
        continue;
      }

      return { kind: 'no-file', fileID };
    }

    types.set(fileID, row.rule_type ?? '');
  }

  const extra = from.kind === 'action' ? findExtra(giveRules.uploads, types) : null;

  if (extra !== null) {
    return { kind: 'too-many-files', fileID: extra };
  }

  for (const fileID of types.keys()) {
    const held = heldFiles.get(fileID);

    if (uploads.has(fileID) && held !== undefined) {
      const saved = await writeSaved(tx, heldFiles, {
        fileID,
        held,
        feature: FILES_SERVICE,
        madeWith: request.message,
        threadIDs: [request.threadID],
      });

      if (saved === null) {
        return { kind: 'no-file', fileID };
      }

      continue;
    }

    const isOpen = await probeCanOpen(tx, giveRules, fileID, {
      kind: 'thread',
      threadID: request.threadID,
    });

    if (!isOpen) {
      await tx.append({
        kind: FILE_KINDS.opened,
        subject: { type: BYTES_SUBJECT_TYPE, id: fileID },
        clear: { threadID: request.threadID },
      });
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
    const ofRule = [...types].filter(([, type]) => rule.types.includes(type));
    const extra = ofRule[rule.maxPerMessage ?? ofRule.length];

    if (extra !== undefined) {
      return extra[0];
    }
  }

  return null;
}
