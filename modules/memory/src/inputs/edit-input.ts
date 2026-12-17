import { z } from 'zod';
import { contentFields, itemField, versionField } from './content-fields.ts';

// Each field left out keeps the item's current value.
export const editInput = z
  .strictObject({
    item: itemField,
    version: versionField,
    text: contentFields.text.optional(),
    subject: contentFields.subject.optional(),
    from: contentFields.from.optional(),
    until: contentFields.until.optional(),
    gist: contentFields.gist.optional(),
    topic: contentFields.topic.optional(),
    triggers: contentFields.triggers.optional(),
  })
  .refine((input) => Object.keys(input).length > 2, { error: 'set at least one field to change' });

export type EditInput = z.infer<typeof editInput>;
