import { z } from 'zod';
import { modelSettingSchema } from './model-setting-schema.ts';
import { POST_FIELDS } from './post-fields.ts';
import { returnOnSchema } from './return-on-schema.ts';

export const createInput = z
  .object({
    ...POST_FIELDS,
    message: POST_FIELDS.message.describe(
      "The brief. Include the facts needed: the new thread won't see this chat.",
    ),
    agentID: z.string().optional().describe('Leave it out to continue as yourself.'),
    model: modelSettingSchema.optional().describe('A model to try there.'),
    tools: z
      .array(z.string())
      .optional()
      .describe(
        'Names of the tools the work may use. Leave it out to give the tools you may use. An empty list gives no working tools.',
      ),
    blind: z
      .boolean()
      .optional()
      .describe(
        'true for an independent review, without persona, personal instructions, memory or working tools.',
      ),
    returnOn: returnOnSchema
      .optional()
      .describe(
        'wake, the usual, wakes you here with the first result. next-turn gives it to your next turn. none keeps it in the thread.',
      ),
    report: z
      .object({ threadID: z.string() })
      .optional()
      .describe(
        'Posts the final reply in that thread for {{ owner.name }} alone. Leave returnOn out or set it to none.',
      ),
  })
  .refine((asked) => asked.message.trim() !== '' || (asked.files ?? []).length > 0, {
    error: 'set message to the words of the message',
    path: ['message'],
  });

export type CreateInput = z.infer<typeof createInput>;
