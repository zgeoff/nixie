import type { EventLog } from '@heynixie/events';
import { readImportedFile } from '@heynixie/files/import';
import { IMAGE_KINDS, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { parseImagesClear } from '../state/parse-images-clear.ts';

type LogRead = Parameters<EventLog['read']>[0];

export interface ImportedImage {
  readonly subject: { readonly type: string; readonly id: string };
  readonly fileID: string;
  readonly bytes: Uint8Array;

  // Whether the picture counts as a photo of the user's.
  readonly hasPhoto: boolean;
}

// A picture that an import brought, by the ID that the model knows it by, for another import that
// copies it. Null when none came in under that ID.
export async function readImportedImage(
  tx: LogRead,
  log: EventLog,
  shortID: string,
): Promise<ImportedImage | null> {
  const subject = await log.resolveShortID(tx, shortID);

  if (subject?.type !== IMAGE_SUBJECT_TYPE) {
    return null;
  }

  const events = await log.read(tx, { subject });

  for (const event of events) {
    const made = parseImagesClear(event.kind, event.clear);

    if (made.kind === IMAGE_KINDS.drawn || made.kind === IMAGE_KINDS.imported) {
      const file = await readImportedFile(tx, log, made.clear.file);

      const bytes = file?.bytes ?? null;

      return bytes === null
        ? null
        : {
            subject,
            fileID: made.clear.file,
            bytes,
            hasPhoto: made.kind === IMAGE_KINDS.imported && made.clear.hasPhoto,
          };
    }
  }

  return null;
}
