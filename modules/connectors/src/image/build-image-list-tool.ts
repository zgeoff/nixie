import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { sql } from 'kysely';
import { z } from 'zod';
import { buildImageOutput } from './build-image-output';
import { imageDeclaration } from './image-declaration';
import { imageIDInput } from './image-id-input';
import type { ImageTables } from './image-tables';
import { readImageEntry } from './read-image-entry';
import { readImageNames } from './read-image-names';
import { readImagePrompts } from './read-image-prompts';
import { refuseImage } from './refuse-image';
import type { ImageToolOptions } from './types';

const defaultLimit = 20;

const listInput = z.strictObject({
  isPinned: z
    .boolean()
    .exactOptional()
    .describe(
      'true lists only pinned images, and false only unpinned ones. Leave it out to list both.',
    ),
  from: imageIDInput
    .exactOptional()
    .describe(
      'The ID of an image, such as k3v9q2m7xa, to list only the edits made from it. ' +
        'Leave it out to list every image.',
    ),
  limit: wholeNumber()
    .min(1)
    .max(50)
    .exactOptional()
    .describe(
      `The most images a page lists, from 1 to 50. Leave it out for ${String(defaultLimit)}.`,
    ),
  after: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      "The page before's next value, to list the images older than it. Leave it out for the newest page.",
    ),
});

const listOutput = buildImageOutput(['images', 'next', 'refused']);

export function buildImageListTool(options: ImageToolOptions): ToolDefinition {
  return defineTool({
    name: 'image.list',
    description:
      'Lists the stored images from every conversation, newest first. Each shows its ID, name, ' +
      'prompt, the image it was edited from, whether it is pinned, and when it was made. Use it to ' +
      'find a picture to show again with image.read, edit with image.draw, or send with ' +
      'file.send. A forgotten image lists with no name or prompt. When next is not null, more ' +
      'images are left.',
    input: listInput,
    output: listOutput.output,
    declaration: { ...imageDeclaration, effects: ['read'], results: listOutput.results },
    execution: 'direct',
    run: async (call) => {
      const input = call.input;
      const limit = input.limit ?? defaultLimit;

      const parent =
        input.from === undefined ? null : await readImageEntry(options.log, input.from);

      if (parent?.kind === 'missing') {
        return {
          status: 'ok',
          ...refuseImage('UNKNOWN_IMAGE', `The image ${input.from ?? ''} is no image.`),
        };
      }

      if (parent?.kind === 'forgotten') {
        return {
          status: 'ok',
          ...refuseImage('IMAGE_FORGOTTEN', `The image ${parent.row.image_id} was forgotten.`),
        };
      }

      const after = input.after ?? '';
      const pinned = input.isPinned === true ? 1 : 0;
      const parentID = parent?.kind === 'ok' ? parent.row.image_id : '';

      const rows = await options.log.writer.db
        .$extendTables<ImageTables>()
        .selectFrom('images')
        .selectAll()
        .$if(input.isPinned !== undefined, (query) => query.where('is_pinned', '=', pinned))
        .$if(parent !== null, (query) => query.where('parent_id', '=', parentID))
        .$if(input.after !== undefined, (query) =>
          query.where(sql`rowid`, '<', sql`(select rowid from images where image_id = ${after})`),
        )
        .orderBy(sql`rowid`, 'desc')
        .limit(limit + 1)
        .execute();

      const page = rows.slice(0, limit);

      const [prompts, names] = await Promise.all([
        readImagePrompts(options.log, page),
        readImageNames(
          options.log,
          page.map((row) => row.image_id),
        ),
      ]);

      const hasMore = rows.length > limit;

      return {
        status: 'ok',
        result: {
          images: page.map((row) => ({
            image: row.image_id,
            name:
              prompts.get(row.image_id)?.isForgotten === true
                ? null
                : (names.get(row.image_id) ?? null),
            isPinned: row.is_pinned === 1,
            from: row.parent_id,
            prompt: prompts.get(row.image_id)?.prompt ?? null,
            isForgotten: prompts.get(row.image_id)?.isForgotten ?? false,
            at: new Date(row.created_at).toISOString(),
          })),
          next: hasMore ? (page.at(-1)?.image_id ?? null) : null,
        },
      };
    },
  });
}
