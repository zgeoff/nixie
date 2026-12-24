import type { JsonObject } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';

// The parts of a message that the user pasted, which its record keeps sealed beside the words.
export function toPastedPayload(message: Pick<ThreadMessage, 'pasted'>): JsonObject {
  const pasted = message.pasted ?? [];

  return pasted.length === 0
    ? {}
    : {
        pasted: pasted.map((span) => ({ start: span.start, end: span.end, source: span.source })),
      };
}
