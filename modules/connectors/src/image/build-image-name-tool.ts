import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildImageOutput } from './build-image-output';
import { imageIDInput } from './image-id-input';
import { noteDeclaration } from './note-declaration';
import { refuseImage } from './refuse-image';
import type { ImageToolOptions } from './types';
import { writeImageName } from './write-image-name';

const nameInput = {
  type: 'object',
  properties: {
    image: imageIDInput,
    name: {
      type: ['string', 'null'],
      minLength: 1,
      maxLength: 200,
      description:
        'The name to give the image, such as "cove, final", up to 200 characters. Pass null to ' +
        'clear the name.',
    },
  },
  required: ['image', 'name'],
  additionalProperties: false,
};

const nameArguments = z.object({ image: z.string(), name: z.string().nullable() });
const nameOutput = buildImageOutput(['image', 'name', 'refused']);

export function buildImageNameTool(options: ImageToolOptions): ToolDefinition {
  return {
    name: 'image.name',
    description:
      'Names a stored image, and image.list shows the name beside it. Use it so you and ' +
      '{{ owner.name }} can tell versions apart, such as a draft and the final. A new name ' +
      'replaces the old one.',
    input: nameInput,
    output: nameOutput.output,
    declaration: { ...noteDeclaration, content: ['name'], results: nameOutput.results },
    execution: 'direct',
    run: async (call, context) => {
      const input = nameArguments.parse(call.input);

      const entry = await writeImageName(options, {
        thread: context.run.thread,
        image: input.image,
        name: input.name,
      });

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

      return { status: 'ok', result: { image: entry.row.image_id, name: input.name } };
    },
  };
}
