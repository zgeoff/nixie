import { z } from 'zod';

const ONE_ID_ISSUE = 'give exactly one of messageID and actionID';

// One of the two, which the operation can say only in words: a model's tool takes one object.
export const forgetInput = z
  .strictObject(
    {
      messageID: z
        .union([
          z.string().min(1).meta({ field: 'id', subjectType: 'conversation.message' }),
          z.string().min(1).meta({ field: 'id', subjectType: 'threads.message' }),
        ])
        .describe('The message to forget, such as msg_4k2p. Leave out actionID with it.')
        .exactOptional(),
      actionID: z
        .string()
        .min(1)
        .meta({ field: 'id', subjectType: 'kernel.action' })
        .describe(
          'A tool call of yours in this conversation to forget, such as act_7k2m. Leave out messageID with it.',
        )
        .exactOptional(),
    },
    { error: ONE_ID_ISSUE },
  )
  .refine((input) => (input.messageID === undefined) !== (input.actionID === undefined), {
    error: ONE_ID_ISSUE,
  });

export type ForgetInput = z.infer<typeof forgetInput>;

export const forgetOutput = z.object({
  kind: z.literal('forgotten'),
});

export type Forgotten = z.infer<typeof forgetOutput>;
