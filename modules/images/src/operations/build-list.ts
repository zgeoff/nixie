import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { IMAGE_SUBJECT_TYPE, READS_IMAGES } from '../constants.ts';
import { readImageRow } from '../state/read-image-row.ts';
import { toImageID } from '../state/to-image-id.ts';
import type { ImageRow, ImagesOptions, ImagesScope } from '../types.ts';
import { imageFacts, noImage } from './constants.ts';
import { describeImageRefusal } from './describe-image-refusal.ts';
import { readImageFacts } from './read-image-facts.ts';

const DEFAULT_LIMIT = 20;
const MOST_LISTED = 50;
const imageID = field.id(IMAGE_SUBJECT_TYPE);

const listInput = z.strictObject({
  isPinned: z
    .boolean()
    .optional()
    .describe('true lists only pinned pictures, and false only the others. Leave it out for both.'),
  isForgotten: z
    .boolean()
    .optional()
    .describe('false leaves out what was forgotten, and true lists nothing else.'),
  fromImageID: imageID
    .optional()
    .describe('Lists only the edits that started from this picture, such as img_4d2s.'),
  limit: z.int().min(1).max(MOST_LISTED).optional().describe('How many to list, 20 when left out.'),
  after: imageID
    .optional()
    .describe('For the next page, the next that the page before returned. Leave it out to start.'),
});

type ListInput = z.infer<typeof listInput>;

const listOutput = z.object({
  // newest first
  images: z.array(imageFacts),

  // what to pass as after for the next page, or null on the last
  next: imageID.nullable(),
});

export function buildList(
  options: Pick<ImagesOptions, 'readShortID'>,
): Operation<ImagesScope, ListInput, z.infer<typeof listOutput>, z.infer<typeof noImage>> {
  return {
    description:
      'Lists the pictures of the library, newest first, with the ID, the name, the prompt and the time of each. Use it to find a picture from earlier. To look at one, use images_read. A forgotten picture stays in the list with no name and no prompt.',
    input: listInput,
    output: listOutput,
    refusal: noImage,
    describeRefusal: describeImageRefusal,
    impact: () => READS_IMAGES,
    describe: () => ({ sentence: 'List the pictures', fields: [] }),
    apply: async (tx, input) => {
      const last = input.after === undefined ? null : await readImageRow(tx, input.after);

      if (input.after !== undefined && last === null) {
        return refuse({ kind: 'no-image', imageID: input.after });
      }

      const limit = input.limit ?? DEFAULT_LIMIT;

      const found = await readRows(tx, input, last?.seq ?? null, limit + 1);

      const page = found.slice(0, limit);
      const oldest = page.at(-1);

      const images = await readImageFacts(tx, options, page);

      return done({
        images: [...images],
        next: found.length > limit && oldest !== undefined ? toImageID(oldest.image_id) : null,
      });
    },
  };
}

function readRows(
  tx: Pick<ReadTx<ImagesScope>, 'db'>,
  input: ListInput,
  beforeSeq: number | null,
  limit: number,
): Promise<ImageRow[]> {
  const pinnedMark = input.isPinned === true ? 1 : 0;
  const forgottenMark = input.isForgotten === true ? 1 : 0;
  const from = input.fromImageID;

  return tx.db
    .selectFrom('images_images')
    .selectAll()
    .$if(input.isPinned !== undefined, (query) => query.where('is_pinned', '=', pinnedMark))
    .$if(input.isForgotten !== undefined, (query) =>
      query.where('is_forgotten', '=', forgottenMark),
    )
    .$if(from !== undefined, (query) => query.where('from_image_id', '=', from ?? null))
    .$if(beforeSeq !== null, (query) => query.where('seq', '<', beforeSeq ?? 0))
    .orderBy('seq', 'desc')
    .limit(limit)
    .execute();
}
