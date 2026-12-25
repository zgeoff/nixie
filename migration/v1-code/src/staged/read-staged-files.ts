import type { EventLog } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { findFilePath } from '../find-file-path.ts';
import { findStreamName } from '../find-stream-name.ts';
import type { StagedFile, V1CodeFile } from '../types.ts';
import { pickGoneKind } from './pick-gone-kind.ts';

// Each v1 file's bytes, from the attachment at its position on its tool result's staged history
// event, and its path from the result's fields. Throws when the history holds the result but not
// the attachment, which only damage leaves.
export async function readStagedFiles(
  tx: ReadTransaction,
  log: EventLog,
  files: readonly V1CodeFile[],
  eventIDOf: (sequence: number) => string,
): Promise<ReadonlyMap<string, StagedFile>> {
  const staged = new Map<string, StagedFile>();

  for (const file of files) {
    const eventID = eventIDOf(file.sequence);

    const payload = await log.readPayload(tx, eventID);

    if (payload.kind === 'erased') {
      const envelope = await log.readEnvelope(tx, eventID);

      staged.set(file.fileID, { kind: pickGoneKind(payload.erasedAtMs, envelope?.clear ?? {}) });
      continue;
    }

    if (payload.kind !== 'present') {
      throw new Error(
        `the history event of v1 record ${String(file.sequence)} reads as ${payload.kind}`,
      );
    }

    const attachment = await log.readAttachment(tx, `${eventID}:${String(file.position)}`);

    if (attachment.kind !== 'present') {
      throw new Error(
        `the attachment ${String(file.position)} of v1 record ${String(file.sequence)} reads as ${attachment.kind}`,
      );
    }

    staged.set(file.fileID, {
      kind: 'present',
      content: attachment.bytes,
      path: findFilePath(payload.payload['fields'], file.fileID),
      stream: findStreamName(payload.payload['fields'], file.fileID),
    });
  }

  return staged;
}
