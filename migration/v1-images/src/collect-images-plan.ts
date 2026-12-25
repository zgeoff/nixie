import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { ImageImport, ImageImportName, ImageImportOrigin } from '@heynixie/images/import';
import { MESSAGE_SUBJECT_TYPE } from '@heynixie/threads/import';
import invariant from 'tiny-invariant';
import type { ImagesPlan, StagedImage, V1Image, V1ImagesSource } from './types.ts';

export interface ImagesPlanInputs {
  readonly source: V1ImagesSource;

  // what the staged history holds of each image, and its newest name, by its v1 ID
  readonly staged: ReadonlyMap<string, StagedImage>;
  readonly names: ReadonlyMap<string, ImageImportName>;

  // the v1 records that repeat the name or the prompt of each image, by its v1 ID
  readonly quotes: ReadonlyMap<string, readonly number[]>;
  readonly assistantID: string;

  // the staged history event of each v1 record
  readonly eventIDOf: (sequence: number) => string;
  readonly newID: () => string;
  readonly newFileShortID: () => string;
}

const REASONS = {
  forgotten: 'v1 had forgotten the image',
  lost: "the key of the tool result that held the image is gone, so the image can't be read",
} as const;

// One picture for each v1 image whose bytes the history still holds. The rest are left out, each with
// its reason, and an edit of one comes without the link to it.
export function collectImagesPlan(inputs: ImagesPlanInputs): ImagesPlan {
  const kept = new Map<string, V1Image>();

  const pictures: ImageImport[] = [];
  const left = { forgotten: 0, lost: 0 };

  for (const image of inputs.source.images) {
    const staged = inputs.staged.get(image.imageID);

    invariant(
      staged !== undefined,
      () => `the import reads every image, and missed ${image.imageID}`,
    );

    if (staged.kind === 'gone') {
      left[staged.reason] += 1;
      continue;
    }

    kept.set(image.imageID, image);

    const call = inputs.source.calls.get(image.sequence) ?? null;
    const names = inputs.source.names.filter((mark) => mark.imageID === image.imageID);
    const pin = inputs.source.pins.findLast((mark) => mark.imageID === image.imageID);

    pictures.push({
      imageID: image.uuid,
      shortID: image.imageID,
      fileID: inputs.newID(),
      fileShortID: inputs.newFileShortID(),
      content: staged.content,
      size: image.size,
      atMs: image.createdAtMs,
      actorID: inputs.assistantID,
      origin: buildOrigin(image, staged, kept, inputs.eventIDOf),
      sourceEventID: inputs.eventIDOf(image.sequence),
      quotingEventIDs: [
        ...(call === null ? [] : [call]),
        ...names.map((mark) => mark.sequence),
        ...(inputs.quotes.get(image.imageID) ?? []),
      ].map((sequence) => inputs.eventIDOf(sequence)),
      name: inputs.names.get(image.imageID) ?? null,
      pinnedAtMs: image.isPinned ? (pin?.atMs ?? image.createdAtMs) : null,
    });
  }

  const reasons = (['forgotten', 'lost'] as const).filter((reason) => left[reason] > 0);

  return {
    pictures,
    left,
    accounted: {
      images: {
        kind: 'rows',
        imported: pictures.length,
        skipped: left.forgotten,
        pending: 0,
        unrepresentable: left.lost,
      },
    },
    excluded: reasons.map((reason) => ({
      table: 'images',
      rows: left[reason],
      reason: REASONS[reason],
    })),
  };
}

// What v1's own profile and model read as when v1 kept none.
const UNKNOWN = 'unknown';

type PresentImage = Extract<StagedImage, { readonly kind: 'present' }>;

// Forgetting what an import came from forgets the import: the message that brought a photo, or the
// file of a code run. The message has the ID of its history event.
function buildOrigin(
  image: V1Image,
  staged: PresentImage,
  kept: ReadonlyMap<string, V1Image>,
  eventIDOf: (sequence: number) => string,
): ImageImportOrigin {
  if (image.source === 'draw') {
    const parent = image.parentID === null ? undefined : kept.get(image.parentID);

    return {
      kind: 'drawn',
      prompt: staged.prompt,
      fromImageID: parent?.uuid ?? null,
      referenceImageIDs: (staged.references ?? []).flatMap((imageID) => {
        const reference = kept.get(imageID);

        return reference === undefined ? [] : [reference.uuid];
      }),
      profile: image.profile ?? UNKNOWN,
      model: image.model ?? UNKNOWN,
    };
  }

  if (image.source === 'file') {
    return {
      kind: 'imported',
      hasPhoto: false,
      copies:
        staged.sourceFileID === null ? [] : [{ type: FILE_SUBJECT_TYPE, id: staged.sourceFileID }],
    };
  }

  return {
    kind: 'imported',
    hasPhoto: true,
    copies:
      image.sourceSequence === null
        ? []
        : [{ type: MESSAGE_SUBJECT_TYPE, id: eventIDOf(image.sourceSequence) }],
  };
}
