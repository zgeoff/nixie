import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildImageOutput } from './build-image-output';
import { imageDeclaration } from './image-declaration';
import { imageIDInput } from './image-id-input';
import { imagePinnedCodec } from './image-pinned-codec';
import type { ImageTables } from './image-tables';
import { imageUnpinnedCodec } from './image-unpinned-codec';
import { readImageEntry } from './read-image-entry';
import { refuseImage } from './refuse-image';
import type { ImageToolOptions } from './types';

const pinInput = z.strictObject({ image: imageIDInput });
const pinOutput = buildImageOutput(['image', 'isPinned', 'refused']);

export function buildImagePinTool(options: ImageToolOptions, isPinned: boolean): ToolDefinition {
  return defineTool({
    name: isPinned ? 'image.pin' : 'image.unpin',
    description: isPinned
      ? 'Pins a stored image, so image.list with isPinned true finds it among the rest. Use it ' +
        'for a picture you or {{ owner.name }} will want again, such as a final version. A pin ' +
        "only marks the image in the list, and doesn't keep it when it's forgotten."
      : 'Unpins a stored image, so image.list with isPinned true stops listing it. Use it when ' +
        'a pinned picture is no longer one to come back to. The image itself stays, and ' +
        'image.list still shows it without the filter.',
    input: pinInput,
    output: pinOutput.output,
    declaration: { ...imageDeclaration, effects: ['write'], results: pinOutput.results },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;

      const entry = await readImageEntry(options.log, input.image);

      if (entry.kind === 'missing') {
        return {
          status: 'ok',
          ...refuseImage('UNKNOWN_IMAGE', `The image ${input.image} is no image.`),
        };
      }

      if (entry.kind === 'forgotten') {
        return {
          status: 'ok',
          ...refuseImage('IMAGE_FORGOTTEN', `The image ${entry.row.image_id} was forgotten.`),
        };
      }

      const codec = isPinned ? imagePinnedCodec : imageUnpinnedCodec;

      await withWriteTransaction(options.log.writer, async (tx) => {
        await writeRecordsInTransaction(tx, options.log, [
          {
            kind: codec.kind,
            definitions: options.definitions(),
            thread: context.run.thread,
            payload: codec.encode({ image: entry.row.image_id }),
          },
        ]);

        await tx
          .$extendTables<ImageTables>()
          .updateTable('images')
          .set({ is_pinned: isPinned ? 1 : 0 })
          .where('image_id', '=', entry.row.image_id)
          .execute();
      });

      return { status: 'ok', result: { image: entry.row.image_id, isPinned } };
    },
  });
}
