import type { Log } from '@heynixie/log/records';
import { readOwnerImage } from '@heynixie/tasks/inbox';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';

const logReadImageInput = {
  type: 'object',
  properties: {
    eventID: {
      type: 'string',
      pattern: '^#?[1-9][0-9]{0,14}$',
      description:
        'The eventID of the message that holds the image, as log.read shows it, such as 4182.',
    },
    number: {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      description:
        'Which image of that message, from 1, as its <dropped-image> marker, a moment.read ' +
        'record or a memory.recall item numbers it, such as 2.',
    },
  },
  required: ['eventID', 'number'],
  additionalProperties: false,
};

const logReadImageOutput = {
  type: 'object',
  properties: {
    eventID: { type: 'string' },
    number: { type: 'integer' },
    mediaType: { type: 'string' },
  },
  required: ['eventID', 'number', 'mediaType'],
  additionalProperties: false,
};

const logReadImageArguments = z.object({
  eventID: z.string(),
  number: z.int(),
});

export function buildLogReadImageTool(log: Pick<Log, 'deploymentKey' | 'writer'>): ToolDefinition {
  return {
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
      const input = logReadImageArguments.parse(call.input);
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
  };
}
