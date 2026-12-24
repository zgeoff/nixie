import { z } from 'zod';
import { contentFields, itemIDField, versionField } from './content-fields.ts';

// Each field left out keeps the item's current value.
export const editInput = z
  .strictObject({
    itemID: itemIDField,
    version: versionField,
    text: contentFields.text.optional(),
    subject: contentFields.subject.optional(),
    sourceIDs: contentFields.sourceIDs
      .optional()
      .describe(
        `${contentFields.sourceIDs.description ?? ''} These join the sources the item already cites.`,
      ),
    until: contentFields.until
      .optional()
      .describe(
        'When the fact stops being true. After it, the item no longer comes to mind or shows in a search. Pass null when the fact no longer ends.',
      ),
    gist: contentFields.gist.optional(),
    topic: contentFields.topic.optional(),
    triggers: contentFields.triggers
      .optional()
      .describe(
        `${contentFields.triggers.description ?? ''} The list replaces the old one, and [] clears it.`,
      ),
  })
  .refine((input) => Object.keys(input).length > 2, { error: 'set at least one field to change' });

export type EditInput = z.infer<typeof editInput>;
