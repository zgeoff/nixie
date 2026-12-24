import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_IMAGES, IMAGE_KINDS, IMAGE_LIMITS, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { readKeptImage } from '../state/read-kept-image.ts';
import { readSourceRefs } from '../state/read-source-refs.ts';
import type { ImagesScope } from '../types.ts';
import { imageIDField, imageRefusal, keptImage } from './constants.ts';
import type { ImageRefusal } from './constants.ts';
import { describeImageRefusal } from './describe-image-refusal.ts';

const nameInput = z.strictObject({
  imageID: imageIDField,
  name: z
    .string()
    .trim()
    .min(1)
    .max(IMAGE_LIMITS.nameCharacters)
    .nullable()
    .describe('The name, such as "cove, final". It replaces an older one, and null clears it.'),
});

export function buildName(): Operation<
  ImagesScope,
  z.infer<typeof nameInput>,
  z.infer<typeof keptImage>,
  ImageRefusal
> {
  return {
    description:
      'Names a picture of the library, which images_list then shows beside it. Use it so that you and {{ owner.name }} can tell versions apart, such as a draft and the final.',
    input: nameInput,
    content: ['name'],
    output: keptImage,
    refusal: imageRefusal,
    describeRefusal: describeImageRefusal,
    impact: () => CHANGES_IMAGES,
    describe: (input) => ({
      sentence: input.name === null ? 'Clear the name of a picture' : 'Name a picture',
      fields: input.name === null ? [] : [{ label: 'Name', value: input.name }],
    }),
    apply: async (tx, input) => {
      const found = await readKeptImage(tx, input.imageID);

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      await tx.append({
        kind: IMAGE_KINDS.named,
        subject: { type: IMAGE_SUBJECT_TYPE, id: input.imageID },
        references: await readSourceRefs(tx, input.imageID),
        payload: { name: input.name },
      });

      return done({ imageID: input.imageID });
    },
  };
}
