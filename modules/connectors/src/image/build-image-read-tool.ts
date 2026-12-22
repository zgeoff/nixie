import { defineTool, imageRegionInput } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { fitFetchedImage } from '../fetch/fit-fetched-image';
import { buildImageOutput } from './build-image-output';
import { cropImage } from './crop-image';
import { imageDeclaration } from './image-declaration';
import { imageIDInput } from './image-id-input';
import { readImageEntry } from './read-image-entry';
import { readImagePrompts } from './read-image-prompts';
import { refuseImage } from './refuse-image';
import type { ImageToolOptions } from './types';

const readInput = z.strictObject({
  image: imageIDInput,
  region: imageRegionInput
    .exactOptional()
    .describe(
      'The part of the image to show enlarged, such as { "left": 0.5, "top": 0.1, "width": 0.2, ' +
        '"height": 0.3 }. Leave it out to see the whole image.',
    ),
});

const readOutput = buildImageOutput(['image', 'from', 'prompt', 'size', 'refused']);

export function buildImageReadTool(options: ImageToolOptions): ToolDefinition {
  return defineTool({
    name: 'image.read',
    description:
      'Shows you a stored image again, whole or one part of it enlarged, with the prompt it was ' +
      'drawn from, or null for an imported one. Use it to look at a picture from earlier before ' +
      'you edit it or talk about it, and pass region to look closely at a detail. To find an ' +
      'image, use image.list, and to show one to {{ owner.name }} in the chat, use file.send.',
    input: readInput,
    output: readOutput.output,
    declaration: { ...imageDeclaration, effects: ['read'], results: readOutput.results },
    execution: 'direct',
    run: async (call) => {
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

      const prompts = await readImagePrompts(options.log, [entry.row]);

      const shown =
        input.region === undefined
          ? await fitFetchedImage(entry.bytes, options.imageLongEdge)
          : await cropImage(entry.bytes, input.region, options.imageLongEdge);

      if (input.region !== undefined && shown.kind === 'unreadable') {
        return {
          status: 'ok',
          ...refuseImage('IMAGE_UNREADABLE', `This image cannot be cropped: ${shown.reason}.`),
        };
      }

      return {
        status: 'ok',
        result: {
          image: entry.row.image_id,
          from: entry.row.parent_id,
          prompt: prompts.get(entry.row.image_id)?.prompt ?? null,
          size: entry.row.size,
        },
        images: shown.kind === 'image' ? [shown.image] : [],
      };
    },
  });
}
