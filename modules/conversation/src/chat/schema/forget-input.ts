import { z } from 'zod';

const ONE_ID_ISSUE =
  'set one of messageID, an ID that conversation.post or conversation.read gave, and actionID';

// One of the two, which the operation can say only in words: a model's tool takes one object.
export const forgetInput = z
  .strictObject(
    {
      messageID: z
        .string()
        .min(1)
        .meta({ field: 'id', subjectType: 'threads.message' })
        .describe('The message to forget, such as msg_4k2p. Leave out actionID with it.')
        .exactOptional(),
      actionID: z
        .string()
        .min(1)
        .meta({ field: 'id', subjectType: 'kernel.action' })
        .describe(
          'A tool call of yours in this conversation to forget, such as act_7k2m, with what it was given and what it returned. Leave out messageID with it.',
        )
        .exactOptional(),
    },
    { error: ONE_ID_ISSUE },
  )
  .refine((input) => (input.messageID === undefined) !== (input.actionID === undefined), {
    error: ONE_ID_ISSUE,
  });

export type ForgetInput = z.infer<typeof forgetInput>;

// A record a forgotten message copied. Forgetting the message leaves the record itself untouched.
// sender is the name the app gave the receiver that delivered the copy.
const sourceSchema = z.object({ sender: z.string(), type: z.string(), id: z.string() });

export const forgetOutput = z.object({
  kind: z.literal('forgotten'),
  sources: z.array(sourceSchema),

  // a damaged record hid what it links to, so something that quotes the message may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

export type Forgotten = z.infer<typeof forgetOutput>;
