import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_IMAGES } from '../constants.ts';
import { makeStage } from '../library/make-stage.ts';
import { readLineage } from '../library/read-lineage.ts';
import { writeKept } from '../library/write-kept.ts';
import { formatImageSize } from '../pictures/format-image-size.ts';
import type { ImagesParts, ImagesScope, StagedPicture } from '../types.ts';
import { importedImage } from './constants.ts';

const importInput = z.strictObject({
  fileID: field
    .file({ types: ['image/*'] })
    .describe(
      "The ID of the picture's file, such as fle_8k2m, as a message or a tool's result shows it.",
    ),
});

const importRefusal = z.object({ kind: z.enum(['no-file', 'not-a-picture']) });

type Prepared = StagedPicture | { readonly kind: 'no-file' };

// Keeps a copy of its own, so the picture is the library's from then on.
export function buildImport(
  parts: ImagesParts,
): Operation<
  ImagesScope,
  z.infer<typeof importInput>,
  z.infer<typeof importedImage>,
  z.infer<typeof importRefusal>,
  Prepared
> {
  const stage = makeStage(parts.files);

  return {
    description:
      "Imports a photo {{ owner.name }} sent, or a picture a code run made, into the image library, and returns its new ID. Use it before you draw a changed picture from it, or draw with it as a reference. To only look at a picture, use files_look, which keeps nothing. The library's copy is a PNG of at most 2048 pixels on its long side. A later draw from a photo of {{ owner.name }}'s sends it to the provider.",
    input: importInput,
    output: importedImage,
    refusal: importRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'no-file'
        ? 'No file you can open has that ID. It may have been forgotten.'
        : 'The file is no picture that nixie can read.',
    impact: () => CHANGES_IMAGES,
    describe: (input) => ({
      sentence: 'Keep a picture in the library',
      fields: [{ label: 'Picture', file: { type: FILE_SUBJECT_TYPE, id: input.fileID } }],
    }),
    prepare: async (input, context) => {
      const read = await parts.files.readBytes(context, input.fileID);

      return read.kind === 'read' ? stage(read.bytes, context) : { kind: 'no-file' };
    },
    apply: async (tx, input, prepared) => {
      // The file can be forgotten while nixie reads it.
      const info = await parts.files.readInfo(tx, input.fileID);

      if (prepared.kind === 'no-file' || info === null || 'kind' in info) {
        return refuse({ kind: 'no-file' });
      }

      if (prepared.kind === 'unreadable') {
        return refuse({ kind: 'not-a-picture' });
      }

      const kept = await writeKept(parts.files, tx, prepared, {
        hasPhoto: await parts.isPhoto(tx, input.fileID),

        // A forget takes one step along the copies, so a picture of the library that comes in again
        // names all that the first one came from.
        copies: [
          { type: FILE_SUBJECT_TYPE, id: input.fileID },
          ...(await readLineage(tx, input.fileID)),
        ],
      });

      return done({ ...kept, size: formatImageSize(prepared.size) });
    },
  };
}
