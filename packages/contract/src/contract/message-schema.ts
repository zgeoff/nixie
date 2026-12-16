import { z } from 'zod';

// Who wrote a message: the owner, the assistant, or a feature that delivered it, named in sender.
const fromSchema = z.enum(['owner', 'assistant', 'sender']);

const headSchema = z.object({
  messageID: z.string(),
  atMs: z.int(),
  from: fromSchema,
  sender: z.string().optional(),
});

// A forgotten message keeps its place with no text. A damaged one would not open, and is shown, never dropped.
export const messageSchema = z.discriminatedUnion('state', [
  headSchema.extend({ state: z.literal('present'), text: z.string() }),
  headSchema.extend({ state: z.literal('forgotten') }),
  headSchema.extend({ state: z.literal('damaged') }),
]);
