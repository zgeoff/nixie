import type { EventLog } from '@heynixie/events';
import { readImportedFile } from '@heynixie/files/import';
import type { SubjectRef } from '@heynixie/kernel';
import { IMAGE_KINDS, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { parseImagesClear } from '../state/parse-images-clear.ts';

export interface ImportedImage {
  // the picture, and what it was imported from, whose forget takes each copy of it too
  readonly lineage: readonly SubjectRef[];
  readonly fileID: string;
  readonly bytes: Uint8Array;

  // Whether the picture counts as a photo of the user's.
  readonly hasPhoto: boolean;
}

// A picture that an import brought, by the ID that the model knows it by, for another import that
// copies it. Null when none came in under that ID. Call it outside a transaction, because a
// transaction can't wait for the storage.
export async function readImportedImage(
  store: Parameters<typeof readImportedFile>[0],
  shortID: string,
): Promise<ImportedImage | null> {
  const made = await store.read((tx, log) => readMadeImage(tx, log, shortID));

  if (made === null) {
    return null;
  }

  const file = await readImportedFile(store, made.fileID);

  const bytes = file?.bytes ?? null;

  return bytes === null ? null : { ...made, bytes };
}

async function readMadeImage(
  tx: Parameters<EventLog['read']>[0],
  log: EventLog,
  shortID: string,
): Promise<Omit<ImportedImage, 'bytes'> | null> {
  const subject = await log.resolveShortID(tx, shortID);

  if (subject?.type !== IMAGE_SUBJECT_TYPE) {
    return null;
  }

  const events = await log.read(tx, { subject });

  for (const event of events) {
    const made = parseImagesClear(event.kind, event.clear);

    if (made.kind === IMAGE_KINDS.drawn || made.kind === IMAGE_KINDS.imported) {
      const sources = made.kind === IMAGE_KINDS.imported ? made.clear.sources : [];

      return {
        lineage: [subject, ...sources],
        fileID: made.clear.file,
        hasPhoto: made.kind === IMAGE_KINDS.imported && made.clear.hasPhoto,
      };
    }
  }

  return null;
}
