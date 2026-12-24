import { z } from 'zod';
import { isFromUser } from './is-from-user.ts';
import type { Message } from './types.ts';

const span = z.object({ start: z.int(), end: z.int() });
const spans = z.array(span);
const said = z.object({ text: z.string(), pasted: spans.default([]) });

// Whether the user said any word of the message themselves. One that they only pasted or forwarded
// holds somebody else's words alone, and so may one whose pasted parts can't be placed in its text.
export function isOwnMessage(message: Pick<Message, 'from' | 'value'>): boolean {
  const parsed = said.safeParse(message.value);

  return (
    isFromUser(message) &&
    parsed.success &&
    collectTypedParts(parsed.data).some((part) => /[\p{L}\p{N}]/u.test(part))
  );
}

function collectTypedParts(message: z.infer<typeof said>): readonly string[] {
  const text = message.text;
  const pasted = message.pasted;

  const isPlaced = pasted.every(
    (part, index) =>
      part.start < part.end &&
      part.end <= text.length &&
      part.start >= (pasted[index - 1]?.end ?? 0),
  );

  if (!isPlaced) {
    return [];
  }

  return [
    ...pasted.map((part, index) => text.slice(pasted[index - 1]?.end ?? 0, part.start)),
    text.slice(pasted.at(-1)?.end ?? 0),
  ];
}
