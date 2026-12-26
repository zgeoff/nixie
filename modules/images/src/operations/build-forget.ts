import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ERASES_IMAGE, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { readKeptImage } from '../state/read-kept-image.ts';
import type { ImagesOptions, ImagesScope } from '../types.ts';
import { forgottenImage, imageIDField, noImage } from './constants.ts';
import { describeImageRefusal } from './describe-image-refusal.ts';

const imageID = field.id(IMAGE_SUBJECT_TYPE);
const forgetInput = z.strictObject({ imageID: imageIDField });

const forgetOutput = z.object({
  imageID,

  // a damaged record hid what it links to, so something that quotes the picture may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

const forgetRefusal = z.discriminatedUnion('kind', [
  noImage,
  forgottenImage,

  // only the user forgets a picture that was brought in
  z.object({ kind: z.literal('imported'), imageID }),
]);

export function buildForget(
  options: Pick<ImagesOptions, 'isOwner'>,
): Operation<
  ImagesScope,
  z.infer<typeof forgetInput>,
  z.infer<typeof forgetOutput>,
  z.infer<typeof forgetRefusal>
> {
  return {
    description:
      "Forgets a picture you drew, for good: the picture, its prompt and its name. Use it to remove a drawing you no longer want. It can't be undone, and what you drew from the picture stays. A picture that came from a photo or a file is for {{ owner.name }} to forget.",
    input: forgetInput,
    output: forgetOutput,
    refusal: forgetRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'imported'
        ? 'The picture came from a photo or a file, so it stays until someone forgets it on the Images page.'
        : describeImageRefusal(refusal),
    impact: () => ERASES_IMAGE,
    describe: () => ({ sentence: 'Forget a picture, for good', fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const found = await readKeptImage(tx, input.imageID);

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      if (found.row.origin === 'imported' && !options.isOwner(tx.action.actor)) {
        return refuse({ kind: 'imported', imageID: input.imageID });
      }

      const erased = await tx.forget({ type: IMAGE_SUBJECT_TYPE, id: input.imageID });

      return done({
        imageID: input.imageID,
        ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
      } as const);
    },
  };
}
