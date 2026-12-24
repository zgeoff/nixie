import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { IMAGE_SUBJECT_TYPE, READS_IMAGES } from '../constants.ts';
import { readImageRow } from '../state/read-image-row.ts';
import { toImageID } from '../state/to-image-id.ts';
import type { ImagesScope } from '../types.ts';
import { imageFacts, imageIDField, noImage } from './constants.ts';
import { describeImageRefusal } from './describe-image-refusal.ts';
import { readImageFacts } from './read-image-facts.ts';

const edge = z.number().min(0).lt(1);
const share = z.number().gt(0).max(1);

const pictureRegion = z.object({
  left: edge.describe("Where the part starts, as a share of the picture's width. 0.5 is halfway."),
  top: edge.describe("Where the part starts, as a share of the picture's height."),
  width: share.describe("The part's width, as a share of the picture's width."),
  height: share.describe("The part's height, as a share of the picture's height."),
});

const readInput = z.strictObject({
  imageID: imageIDField,
  region: pictureRegion
    .optional()
    .describe('The part to look at closely. Leave it out to see the whole picture.'),
});

const imageID = field.id(IMAGE_SUBJECT_TYPE);

const shownPicture = z.object({
  fileID: field.file({ types: ['image/png'], isShown: true }),
  region: pictureRegion.optional(),
});

const readOutput = z.discriminatedUnion('isForgotten', [
  imageFacts.omit({ fileID: true }).extend({
    isForgotten: z.literal(false),

    // A region beside a file that isShown is the part to show.
    picture: shownPicture,
  }),
  z.object({ isForgotten: z.literal(true), imageID, fromImageID: imageID.nullable() }),
]);

export function buildRead(): Operation<
  ImagesScope,
  z.infer<typeof readInput>,
  z.infer<typeof readOutput>,
  z.infer<typeof noImage>
> {
  return {
    description:
      'Shows you a picture of the library again, whole or one part of it enlarged, with its name and the prompt it was drawn from. Use it to look at a picture from earlier before you change it or talk about it. To find one, use images_list.',
    input: readInput,
    output: readOutput,
    refusal: noImage,
    describeRefusal: describeImageRefusal,
    impact: () => READS_IMAGES,
    describe: () => ({ sentence: 'Look at a picture of the library', fields: [] }),
    apply: async (tx, input) => {
      const row = await readImageRow(tx, input.imageID);

      if (row === null) {
        return refuse({ kind: 'no-image', imageID: input.imageID });
      }

      if (row.is_forgotten === 1) {
        return done({
          isForgotten: true,
          imageID: input.imageID,
          fromImageID: row.from_image_id === null ? null : toImageID(row.from_image_id),
        });
      }

      const [facts] = await readImageFacts(tx, [row]);

      invariant(facts !== undefined, 'one row gives one picture');

      const { fileID: _shown, ...rest } = facts;

      return done({
        ...rest,
        isForgotten: false,
        picture: {
          fileID: row.file_id,
          ...(input.region === undefined ? {} : { region: input.region }),
        },
      });
    },
  };
}
