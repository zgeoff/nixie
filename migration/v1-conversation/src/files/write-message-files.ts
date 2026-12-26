import type { ImportRecord } from '@heynixie/events/import';
import { buildFileImport } from '@heynixie/files/import';
import { MESSAGE_SUBJECT_TYPE } from '@heynixie/threads/import';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { COPIED_FROM_ROLE, COPIES_ROLE, EVENT_TARGET_TYPE, UPLOADS_FEATURE } from '../constants.ts';
import type { MessageFiles, PlannedMessage } from '../types.ts';
import { readHistoryAttachment } from './read-history-attachment.ts';

interface WriteFilesOptions {
  readonly threadID: string;
  readonly newID: () => string;
  readonly newShortID: () => string;
}

// Copies the files a v1 message brought out of its history record, and returns the events that save
// them. The files copy the message, as a live upload does, so a forget of the message takes them.
// Each file's bytes are stored before the next is read, so the import never holds them all.
export async function writeMessageFiles(
  target: StagedStore,
  message: PlannedMessage,
  options: WriteFilesOptions,
): Promise<MessageFiles> {
  const fileIDs: string[] = [];
  const records: ImportRecord[] = [];
  const files = message.content.kind === 'present' ? message.content.files : [];

  // The last file saved shows first in a list of files, so the last file is saved first.
  for (const file of files.toReversed()) {
    const fileID = options.newID();

    const content = await target.read((tx, log) =>
      readHistoryAttachment(tx, log, message.messageID, file.position),
    );

    const imported = buildFileImport(
      {
        fileID,
        shortID: options.newShortID(),
        name: file.name,
        mediaType: file.mediaType,
        content,
        durationMs: file.durationMs,
        feature: UPLOADS_FEATURE,
        threadIDs: [options.threadID],
        atMs: message.atMs,
        actorID: message.actorID,
        references: [
          { role: COPIES_ROLE, target: { type: MESSAGE_SUBJECT_TYPE, id: message.messageID } },
          ...message.copiedFrom.map((id) => ({
            role: COPIED_FROM_ROLE,
            target: { type: EVENT_TARGET_TYPE, id },
          })),
        ],
      },
      options.newID,
    );

    await target.files.write(fileID, imported.sealed);

    fileIDs.unshift(fileID);
    records.push(...imported.records);
  }

  return { fileIDs, records };
}
