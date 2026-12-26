import type { EventEnvelope, EventLog } from '@heynixie/events';
import { readImportedFile } from '@heynixie/files/import';
import { IMAGE_KINDS, IMAGE_SUBJECT_TYPE, parseImagesClear } from '@heynixie/images/import';
import type { ImageImport } from '@heynixie/images/import';
import type { ReadTransaction } from '@heynixie/storage';
import type { Mismatch, StagedStore } from '@heynixie/v1-import/extension';
import type { ImagesPlan, V1Image } from './types.ts';

// Holds the store to what the import plans for each v1 image. An image left out is absent, and a copy
// has the bytes, prompt, name, pin and photo mark of its v1 image.
export async function readImageMismatches(
  target: StagedStore,
  plan: ImagesPlan,
  images: readonly V1Image[],
): Promise<readonly Mismatch[]> {
  const planned = new Map(plan.pictures.map((picture) => [picture.shortID, picture]));

  const mismatches: Mismatch[] = [];

  for (const image of images) {
    const picture = planned.get(image.imageID);

    const subject = await target.read((tx, log) => log.resolveShortID(tx, image.imageID));

    const isThere = subject?.type === IMAGE_SUBJECT_TYPE;
    const what = `image ${image.imageID}`;

    if (picture === undefined) {
      if (isThere) {
        mismatches.push({ what, detail: 'it was imported, though v1 holds it no more' });
      }

      continue;
    }

    const details = isThere ? await readDifferences(target, picture) : ['it was not imported'];

    mismatches.push(...details.map((detail) => ({ what, detail })));
  }

  return mismatches;
}

async function readDifferences(
  target: StagedStore,
  picture: ImageImport,
): Promise<readonly string[]> {
  const staged = await target.read((tx, log) => readStagedPicture(tx, log, picture));

  if (staged === null) {
    return ['no event says how it was made'];
  }

  const copy = await readImportedFile(target, staged.fileID);

  const bytes = copy?.bytes ?? null;
  const isSame = bytes !== null && Buffer.from(bytes).equals(picture.content);

  return [
    ...(isSame ? [] : ["its copy differs from the history's picture"]),
    ...staged.differences,
  ];
}

interface StagedPicture {
  readonly fileID: string;

  // what the events of the picture say other than v1 did
  readonly differences: readonly string[];
}

async function readStagedPicture(
  tx: ReadTransaction,
  log: EventLog,
  picture: ImageImport,
): Promise<StagedPicture | null> {
  const events = await log.read(tx, {
    subject: { type: IMAGE_SUBJECT_TYPE, id: picture.imageID },
  });

  const made = events.find(
    (event) => event.kind === IMAGE_KINDS.drawn || event.kind === IMAGE_KINDS.imported,
  );

  if (made === undefined) {
    return null;
  }

  const clear = parseImagesClear(made.kind, made.clear);

  if (clear.kind !== IMAGE_KINDS.drawn && clear.kind !== IMAGE_KINDS.imported) {
    return null;
  }

  const prompt = await readText(tx, log, made, 'prompt');

  const named = events.findLast((event) => event.kind === IMAGE_KINDS.named);

  const name = await readText(tx, log, named, 'name');

  const wantPrompt = picture.origin.kind === 'drawn' ? picture.origin.prompt : null;
  const isPinned = events.some((event) => event.kind === IMAGE_KINDS.pinned);

  const differences = [
    ...(prompt === wantPrompt ? [] : ['its prompt differs']),
    ...(name === (picture.name?.text ?? null) ? [] : ['its name differs']),
    ...(isPinned === (picture.pinnedAtMs !== null) ? [] : ['its pin differs']),
    ...(hasSameMark(clear, picture.origin) ? [] : ['its photo mark differs']),
    ...(clear.clear.size === picture.size ? [] : ['its size differs']),
    ...(made.atMs === picture.atMs ? [] : ['its time differs']),
    ...(isSameOrigin(clear, picture.origin) ? [] : ['what it was made from differs']),
  ];

  return { fileID: clear.clear.file, differences };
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

type MadeClear = Extract<
  ReturnType<typeof parseImagesClear>,
  { readonly kind: typeof IMAGE_KINDS.drawn | typeof IMAGE_KINDS.imported }
>;

// Only an import holds the mark, so a drawing has none to differ.
function hasSameMark(made: MadeClear, origin: ImageImport['origin']): boolean {
  return (
    made.kind !== IMAGE_KINDS.imported ||
    origin.kind !== 'imported' ||
    made.clear.hasPhoto === origin.hasPhoto
  );
}

function isSameOrigin(made: MadeClear, origin: ImageImport['origin']): boolean {
  if (made.kind === IMAGE_KINDS.imported) {
    return (
      origin.kind === 'imported' &&
      Bun.deepEquals(
        made.clear.sources,
        origin.copies.map((target) => ({ type: target.type, id: target.id })),
      )
    );
  }

  return (
    origin.kind === 'drawn' &&
    made.clear.from === origin.fromImageID &&
    Bun.deepEquals(made.clear.references, origin.referenceImageIDs) &&
    made.clear.profile === origin.profile &&
    made.clear.model === origin.model
  );
}
