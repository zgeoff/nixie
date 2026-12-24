import { z } from 'zod';

const MESSAGE_ID_ISSUE = 'set messageID to an ID that conversation.post or conversation.read gave';

export const forgetInput = z.object(
  { messageID: z.string({ error: MESSAGE_ID_ISSUE }).min(1, { error: MESSAGE_ID_ISSUE }) },
  { error: MESSAGE_ID_ISSUE },
);

// A record a forgotten message copied. Forgetting the message leaves the record itself untouched.
// sender is the name the app gave the receiver that delivered the copy.
const sourceSchema = z.object({ sender: z.string(), type: z.string(), id: z.string() });

export const forgetOutput = z.object({
  kind: z.literal('forgotten'),
  sources: z.array(sourceSchema),

  // a damaged record hid what it links to, so something that quotes the message may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

export const forgetRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('already-forgotten') }),
  z.object({ kind: z.literal('not-found') }),
]);

export type Forgotten = z.infer<typeof forgetOutput>;

export type ForgetRefusal = z.infer<typeof forgetRefusal>;
