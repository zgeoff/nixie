import { z } from 'zod';

// Who wrote a message: the owner, the assistant, or a feature that delivered it, named in sender.
const fromSchema = z.enum(['owner', 'assistant', 'sender']);

const headSchema = z.object({
  messageID: z.string(),
  atMs: z.int(),
  from: fromSchema,
  sender: z.string().optional(),
});

// A file the message refers to, such as a code run's output, and never its bytes: read them with
// files.read. The text may be blank when a file is set.
const messageFileSchema = z.object({
  file: z.string(),
  name: z.string(),
  bytes: z.int().nonnegative(),
  mediaType: z.string(),
});

// A forgotten message keeps its place with no text. A damaged one would not open, and is shown, never dropped.
export const messageSchema = z.discriminatedUnion('state', [
  headSchema.extend({
    state: z.literal('present'),
    text: z.string(),
    file: messageFileSchema.optional(),
  }),
  headSchema.extend({ state: z.literal('forgotten') }),
  headSchema.extend({ state: z.literal('damaged') }),
]);
