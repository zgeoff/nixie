import type { FrameBlock, FrameInput, ModelInput } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';

// The frame carries each image's bytes, in base64, in place of its digest.
export function toFrameInput(input: ModelInput, images: readonly string[]): FrameInput {
  let next = 0;

  const messages = input.messages.map((message) => {
    if (message.role === 'assistant') {
      return message;
    }

    const content = message.content.map((block): FrameBlock => {
      if (block.type === 'text') {
        return block;
      }

      const data = images[next];

      invariant(data !== undefined, `the step read no bytes for image block ${String(next)}`);

      next += 1;

      return { type: 'image', mediaType: block.mediaType, data };
    });

    return { ...message, content };
  });

  return { ...input, messages };
}
