import type { Log } from '@heynixie/log/records';
import { readOwnerImage } from '@heynixie/tasks/inbox';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';

const logReadImageInput = z.strictObject({
  eventID: z
    .string()
    .regex(/^#?[1-9][0-9]{0,14}$/u)
    .describe(
      'The eventID of the message that holds the image, as log.read shows it, such as 4182.',
    ),
  number: wholeNumber()
    .min(1)
    .max(100)
    .describe(
      'Which image of that message, from 1, as its <dropped-image> marker, a ' +
        'moment.read record or a memory.recall item numbers it, such as 2.',
    ),
});

const logReadImageOutput = z.strictObject({
  eventID: z.string(),
  number: wholeNumber(),
  mediaType: z.string(),
});

export function buildLogReadImageTool(log: Pick<Log, 'deploymentKey' | 'writer'>): ToolDefinition {
  return defineTool({
    name: 'log.read_image',
    description:
      'Shows you one image {{ owner.name }} attached to a message in this conversation. Use it ' +
      'when a <dropped-image> line in log.read, a moment.read record or a memory.recall item ' +
      'points at an image and seeing it would change your answer, because each image takes ' +
      'room this session has little of. To keep a photo, so you can edit it or draw from it, ' +
      'use image.import. It returns image unavailable when the message was forgotten or holds ' +
      'no such image, or when this session holds as many images as it can take.',
    input: logReadImageInput,
    output: logReadImageOutput,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        eventID: 'owner_data',
        number: 'owner_data',
        mediaType: 'owner_data',
      },
    },
    execution: 'direct',

    run: async (call, context) => {
      const input = call.input;
      const eventID = input.eventID.replace(/^#/u, '');

      const image = await readOwnerImage(log, {
        thread: context.run.logThread,
        sequence: Number(eventID),
        position: input.number - 1,
      });

      if (image === null) {
        return { status: 'error', message: 'image unavailable' };
      }

      if (context.run.session?.reserveImages?.([image]) !== true) {
        return {
          status: 'error',
          message: 'image unavailable: this session holds as many images as it can take',
        };
      }

      return {
        status: 'ok',
        result: { eventID, number: input.number, mediaType: image.mediaType },
        images: [image],
      };
    },
  });
}
