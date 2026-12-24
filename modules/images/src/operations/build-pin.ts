import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_IMAGES, IMAGE_KINDS, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { readKeptImage } from '../state/read-kept-image.ts';
import { readSourceRefs } from '../state/read-source-refs.ts';
import type { ImagesScope } from '../types.ts';
import { imageIDField, imageRefusal, keptImage } from './constants.ts';
import type { ImageRefusal } from './constants.ts';
import { describeImageRefusal } from './describe-image-refusal.ts';

const pinInput = z.strictObject({ imageID: imageIDField });

const WORDS = {
  pin: {
    description:
      "Pins a picture of the library, so it shows on {{ owner.name }}'s Images page and images_list finds it among the pinned. Use it for a picture that you or {{ owner.name }} will want again, such as a final version.",
    sentence: 'Pin a picture',
    kind: IMAGE_KINDS.pinned,
  },
  unpin: {
    description:
      "Unpins a picture of the library, so {{ owner.name }}'s Images page shows it only among all pictures. Use it when a pinned picture is no longer one to come back to. The picture stays in the library.",
    sentence: 'Unpin a picture',
    kind: IMAGE_KINDS.unpinned,
  },
} as const;

export function buildPin(
  way: keyof typeof WORDS,
): Operation<ImagesScope, z.infer<typeof pinInput>, z.infer<typeof keptImage>, ImageRefusal> {
  const words = WORDS[way];

  return {
    description: words.description,
    input: pinInput,
    output: keptImage,
    refusal: imageRefusal,
    describeRefusal: describeImageRefusal,
    impact: () => CHANGES_IMAGES,
    describe: () => ({ sentence: words.sentence, fields: [] }),
    apply: async (tx, input) => {
      const found = await readKeptImage(tx, input.imageID);

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      await tx.append({
        kind: words.kind,
        subject: { type: IMAGE_SUBJECT_TYPE, id: input.imageID },
        references: await readSourceRefs(tx, input.imageID),
      });

      return done({ imageID: input.imageID });
    },
  };
}
