import { z } from 'zod';
import { isFromUser } from './is-from-user.ts';
import type { Message } from './types.ts';

const said = z.object({
  text: z.string(),
  pasted: z.array(z.unknown()).default([]),
  fileIDs: z.array(z.unknown()).default([]),
});

// Whether every word of the message is the user's own. A fact from a message that holds a pasted
// part, a dropped part or a file may come from that part, whatever the user typed beside it.
export function isOwnMessage(message: Pick<Message, 'from' | 'value'>): boolean {
  const parsed = said.safeParse(message.value);

  return (
    isFromUser(message) &&
    parsed.success &&
    parsed.data.pasted.length === 0 &&
    parsed.data.fileIDs.length === 0 &&
    /[\p{L}\p{N}]/u.test(parsed.data.text)
  );
}
