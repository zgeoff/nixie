import { z } from 'zod';
import { UNTIL_CONVENTIONS, contentFields } from './content-fields.ts';

export const rememberInput = z.strictObject({
  text: contentFields.text,
  subject: contentFields.subject,
  sourceIDs: contentFields.sourceIDs,
  until: contentFields.until
    .optional()
    .describe(
      `When the fact stops being true, which must be later than now. After it, the item no longer comes to mind or shows in a search. Leave it out for a fact with no end. ${UNTIL_CONVENTIONS}`,
    ),
  gist: contentFields.gist,
  topic: contentFields.topic,
  triggers: contentFields.triggers.optional(),
  isPinned: z
    .boolean()
    .optional()
    .describe(
      'true pins the item, so it is in front of you on every turn. Leave it out for most facts.',
    ),
});

export type RememberInput = z.infer<typeof rememberInput>;
