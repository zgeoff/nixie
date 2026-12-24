import type { EventEnvelope, EventLog } from '@heynixie/events';
import { readImportedFile } from '@heynixie/files/import';
import { IMAGE_KINDS, IMAGE_SUBJECT_TYPE, parseImagesClear } from '@heynixie/images/import';
import type { ImageImport } from '@heynixie/images/import';
import type { ReadTransaction } from '@heynixie/storage';
import type { Mismatch } from '@heynixie/v1-import/extension';
import type { ImagesPlan, V1Image } from './types.ts';

// Holds the store to what the import plans for each v1 image. An image left out is absent, and a copy
// has the bytes, prompt, name, pin and photo mark of its v1 image.
export async function readImageMismatches(
  tx: ReadTransaction,
  log: EventLog,
  plan: ImagesPlan,
  images: readonly V1Image[],
): Promise<readonly Mismatch[]> {
  const planned = new Map(plan.pictures.map((picture) => [picture.shortID, picture]));

  const mismatches: Mismatch[] = [];

  for (const image of images) {
    const picture = planned.get(image.imageID);

    const subject = await log.resolveShortID(tx, image.imageID);

    const isThere = subject?.type === IMAGE_SUBJECT_TYPE;
    const what = `image ${image.imageID}`;

    if (picture === undefined) {
      if (isThere) {
        mismatches.push({ what, detail: 'it was imported, though v1 holds it no more' });
      }

      continue;
    }

    const details = isThere ? await readDifferences(tx, log, picture) : ['it was not imported'];

    mismatches.push(...details.map((detail) => ({ what, detail })));
  }

  return mismatches;
}

async function readDifferences(
  tx: ReadTransaction,
  log: EventLog,
  picture: ImageImport,
): Promise<readonly string[]> {
  const events = await log.read(tx, {
    subject: { type: IMAGE_SUBJECT_TYPE, id: picture.imageID },
  });

  const made = events.find(
    (event) => event.kind === IMAGE_KINDS.drawn || event.kind === IMAGE_KINDS.imported,
  );

  if (made === undefined) {
    return ['no event says how it was made'];
  }

  const clear = parseImagesClear(made.kind, made.clear);

  if (clear.kind !== IMAGE_KINDS.drawn && clear.kind !== IMAGE_KINDS.imported) {
    return ['no event says how it was made'];
  }

  const copy = await readImportedFile(tx, log, clear.clear.file);
  const prompt = await readText(tx, log, made, 'prompt');

  const named = events.findLast((event) => event.kind === IMAGE_KINDS.named);

  const name = await readText(tx, log, named, 'name');

  const bytes = copy?.bytes ?? null;
  const isSame = bytes !== null && Buffer.from(bytes).equals(picture.content);
  const wantPrompt = picture.origin.kind === 'drawn' ? picture.origin.prompt : null;
  const isPinned = events.some((event) => event.kind === IMAGE_KINDS.pinned);

  return [
    ...(isSame ? [] : ["its copy differs from the history's picture"]),
    ...(prompt === wantPrompt ? [] : ['its prompt differs']),
    ...(name === (picture.name?.text ?? null) ? [] : ['its name differs']),
    ...(isPinned === (picture.pinnedAtMs !== null) ? [] : ['its pin differs']),
    ...(clear.clear.hasPhoto === picture.hasPhoto ? [] : ['its photo mark differs']),
  ];
}

async function readText(
  tx: ReadTransaction,
  log: EventLog,
  event: EventEnvelope | undefined,
  field: 'name' | 'prompt',
): Promise<string | null> {
  const read = event === undefined ? null : await log.readPayload(tx, event.eventID);
  const text = read?.kind === 'present' ? read.payload[field] : null;

  return typeof text === 'string' ? text : null;
}
