import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { IMAGE_LIMITS, IMAGE_SUBJECT_TYPE } from '../constants.ts';

const imageID = field.id(IMAGE_SUBJECT_TYPE);

export const imageIDField = imageID.describe(
  "The picture's ID, such as img_4d2s, from any conversation.",
);

// A prompt or a name, which the model wrote.
const pictureWords = field.modelText();

// Why a picture that an operation names can't be used.
export const noImage = z.object({ kind: z.literal('no-image'), imageID });
export const forgottenImage = z.object({ kind: z.literal('forgotten'), imageID });
export const imageRefusal = z.discriminatedUnion('kind', [noImage, forgottenImage]);

// A read of a forgotten picture names what it was edited from, so the page can link on to it.
export const readRefusal = z.discriminatedUnion('kind', [
  noImage,
  forgottenImage.extend({ fromImageID: imageID.nullable() }),
]);

export type ImageRefusal = z.infer<typeof imageRefusal>;

export const keptImage = z.object({ imageID });

const madeImage = {
  imageID,

  // the picture's own size in pixels, such as 1024x1024
  size: z.string(),

  // the model sees the picture at once
  fileID: field.file({ types: ['image/png'], isShown: true }),
};

export const importedImage = z.object(madeImage);

export const drawnImage = z.object({
  ...madeImage,

  // the picture that the edit started from, or null for a new one
  fromImageID: imageID.nullable(),
  profile: z.string(),
  model: z.string(),
});

export const imageFacts = z.object({
  imageID,

  // the ID that the assistant reads for it, which the page shows for a picture with no name
  shortID: z.string(),

  // null for a forgotten one
  fileID: field.file().nullable(),

  // the picture that an edit started from, or null
  fromImageID: imageID.nullable(),

  // drawn here, or brought in from a file, or from a photo of the user's
  origin: z.enum(['drawn', 'file', 'photo']),
  size: z.string(),
  name: pictureWords.nullable(),

  // null for one that was not drawn here
  prompt: pictureWords.nullable(),
  isPinned: z.boolean(),
  isForgotten: z.boolean(),
  madeAtMs: field.time(),
});

export type ImageFacts = z.infer<typeof imageFacts>;

export const promptField = z
  .string()
  .min(1)
  .max(IMAGE_LIMITS.promptCharacters)
  .describe(
    'What to draw, such as "a lighthouse at dusk in watercolour". With fromImageID, the one change to make, such as "make the sky stormy".',
  );
