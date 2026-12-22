import type { Log } from '@heynixie/log/records';
import { readOwnerImage } from '@heynixie/tasks/inbox';
import { defineTool, imageRegionInput, wholeNumber } from '@heynixie/tools/definition';
import type { ImageRegion, ToolDefinition, ToolImage } from '@heynixie/tools/definition';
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
  region: imageRegionInput
    .exactOptional()
    .describe(
      'The part of the image to show enlarged, such as { "left": 0.5, "top": 0.1, "width": 0.2, ' +
        '"height": 0.3 }. Leave it out to see the whole image.',
    ),
});

const logReadImageOutput = z.strictObject({
  eventID: z.string(),
  number: wholeNumber(),
  mediaType: z.string(),
});

type CroppedImage =
  | { readonly kind: 'image'; readonly image: ToolImage }
  | { readonly kind: 'unreadable'; readonly reason: string };

type CropImage = (bytes: Uint8Array, region: ImageRegion) => Promise<CroppedImage>;

export function buildLogReadImageTool(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  cropImage: CropImage,
): ToolDefinition {
  return defineTool({
    name: 'log.read_image',
    description:
      'Shows you one image {{ owner.name }} attached to a message, from any thread, whole or one ' +
      'part of it enlarged. Use it when a <dropped-image> line in log.read, a moment.read record ' +
      'or a memory.recall item points at an image, and pass region to look closely at a detail. ' +
      'To keep a photo, so you can edit it or draw from it, ' +
      'use image.import. It returns image unavailable when the message was forgotten or holds ' +
      'no such image.',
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

    run: async (call) => {
      const input = call.input;
      const eventID = input.eventID.replace(/^#/u, '');

      const image = await readOwnerImage(log, {
        sequence: Number(eventID),
        position: input.number - 1,
      });

      if (image === null) {
        return { status: 'error', message: 'image unavailable' };
      }

      if (input.region !== undefined) {
        const cropped = await cropImage(image.bytes, input.region);

        if (cropped.kind === 'unreadable') {
          return {
            status: 'error',
            message: `This image cannot be cropped: ${cropped.reason}.`,
          };
        }

        return {
          status: 'ok',
          result: { eventID, number: input.number, mediaType: cropped.image.mediaType },
          images: [cropped.image],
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
