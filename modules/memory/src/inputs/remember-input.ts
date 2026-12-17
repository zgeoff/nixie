import { z } from 'zod';
import { contentFields } from './content-fields.ts';

export const rememberInput = z.strictObject({
  text: contentFields.text,
  subject: contentFields.subject,
  from: contentFields.from.optional(),
  until: contentFields.until.optional(),
  gist: contentFields.gist.optional(),
  topic: contentFields.topic.optional(),
  triggers: contentFields.triggers.optional(),
  isPinned: z
    .boolean()
    .optional()
    .describe('Pin the item into every turn. Leave it out to leave the item unpinned.'),
});

export type RememberInput = z.infer<typeof rememberInput>;
