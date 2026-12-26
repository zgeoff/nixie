import type { EventLog } from '@heynixie/events';
import { readImportedFile } from '@heynixie/files/import';
import type { ReadTransaction } from '@heynixie/storage';
import type { FileLinks, PlannedMessage, StagedFile } from '../types.ts';
import { readHistoryAttachment } from './read-history-attachment.ts';

interface NamedFiles {
  readonly fileIDs: readonly string[];

  // By file ID, for each file that an event saved.
  readonly links: ReadonlyMap<string, FileLinks>;
}

// The files a staged message names, in its order, each held to the history attachment the plan has
// at that place. A file that no event saved is null.
export async function readStagedFiles(
  tx: ReadTransaction,
  log: EventLog,
  message: PlannedMessage,
  named: NamedFiles,
): Promise<(StagedFile | null)[]> {
  const planned = message.content.kind === 'present' ? message.content.files : [];
  const files: (StagedFile | null)[] = [];

  for (const [index, fileID] of named.fileIDs.entries()) {
    const file = await readImportedFile(tx, log, fileID);

    const links = named.links.get(fileID);
    const position = planned[index]?.position;

    if (file === null || links === undefined) {
      files.push(null);
      continue;
    }

    const history =
      position === undefined
        ? null
        : await readHistoryAttachment(tx, log, message.messageID, position);

    files.push({
      name: file.name,
      mediaType: file.mediaType,
      threadIDs: file.threadIDs,
      messageIDs: links.messageIDs,

      // sorted, because the order of the references means nothing
      copiedFrom: links.copiedFrom.toSorted(),
      holdsHistoryBytes:
        history !== null && file.bytes !== null && Buffer.from(history).equals(file.bytes),
    });
  }

  return files;
}
