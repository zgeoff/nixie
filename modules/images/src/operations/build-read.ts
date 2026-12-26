import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { IMAGE_SUBJECT_TYPE, READS_IMAGES } from '../constants.ts';
import { readImageRow } from '../state/read-image-row.ts';
import { toImageID } from '../state/to-image-id.ts';
import type { ImageRow, ImagesOptions, ImagesScope } from '../types.ts';
import { imageFacts, imageIDField, readRefusal } from './constants.ts';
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
    .describe(
      'The part to enlarge in a direct call. Leave it out for the whole picture. In scripts, nixie.scripts.show always shows the whole picture.',
    ),
});

const shownPicture = z.object({
  fileID: field.file({ types: ['image/png'], isShown: true }),
  region: pictureRegion.optional(),
});

const readOutput = imageFacts.omit({ fileID: true, isForgotten: true }).extend({
  // A region beside a file that isShown is the part to show.
  picture: shownPicture,
});

type ShortIDPorts = Pick<ImagesOptions, 'readShortID' | 'resolveShortID'>;

export function buildRead(
  options: ShortIDPorts,
): Operation<
  ImagesScope,
  z.infer<typeof readInput>,
  z.infer<typeof readOutput>,
  z.infer<typeof readRefusal>
> {
  return {
    description:
      'Opens a saved picture with its name and prompt. A direct call shows the whole picture or enlarges a region. In a script, use await nixie.scripts.show({ file: result.picture.fileID }) to see the whole picture. To find one, use images_list.',
    input: readInput,
    output: readOutput,
    refusal: readRefusal,
    describeRefusal: describeImageRefusal,
    impact: () => READS_IMAGES,
    describe: () => ({ sentence: 'Look at a picture of the library', fields: [] }),
    apply: async (tx, input) => {
      const row = await readNamedRow(tx, options, input.imageID);

      if (row === null) {
        return refuse({ kind: 'no-image', imageID: input.imageID });
      }

      if (row.is_forgotten === 1) {
        return refuse({
          kind: 'forgotten',
          imageID: input.imageID,
          fromImageID: row.from_image_id === null ? null : toImageID(row.from_image_id),
        });
      }

      const [facts] = await readImageFacts(tx, options, [row]);

      invariant(facts !== undefined, 'one row gives one picture');

      const { fileID: _shown, isForgotten: _kept, ...rest } = facts;

      return done({
        ...rest,
        picture: {
          fileID: row.file_id,
          ...(input.region === undefined ? {} : { region: input.region }),
        },
      });
    },
  };
}

// A link to the page can hold the ID that the assistant reads, which nothing turns into the whole one
// on the way here.
async function readNamedRow(
  tx: Pick<ReadTx<ImagesScope>, 'db' | 'wired'>,
  options: ShortIDPorts,
  imageID: string,
): Promise<ImageRow | null> {
  const row = await readImageRow(tx, imageID);

  if (row !== null) {
    return row;
  }

  const subject = await options.resolveShortID(tx.wired, imageID);

  return subject?.type === IMAGE_SUBJECT_TYPE ? readImageRow(tx, subject.id) : null;
}
