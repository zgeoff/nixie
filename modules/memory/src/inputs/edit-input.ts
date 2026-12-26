import { z } from 'zod';
import { MAX_CITED_SOURCES, MAX_MERGED_ITEMS } from '../constants.ts';
import {
  UNTIL_CONVENTIONS,
  contentFields,
  itemIDField,
  sourceField,
  versionField,
} from './content-fields.ts';

// Each field left out keeps the item's current value.
export const editInput = z
  .strictObject({
    itemID: itemIDField,
    version: versionField,
    text: contentFields.text.optional(),
    subject: contentFields.subject.optional(),
    sourceIDs: z
      .array(sourceField)
      .max(MAX_CITED_SOURCES, {
        error: `set sourceIDs to at most ${MAX_CITED_SOURCES} short IDs of what this item came from`,
      })
      .optional()
      .describe(
        `${contentFields.sourceIDs.description ?? ''} These join the sources the item already cites.`,
      ),
    until: contentFields.until
      .optional()
      .describe(
        `When the fact stops being true. After it, the item no longer comes to mind or shows in a search. Pass null when the fact no longer ends. ${UNTIL_CONVENTIONS}`,
      ),
    gist: contentFields.gist.optional(),
    topic: contentFields.topic.optional(),
    triggers: contentFields.triggers
      .optional()
      .describe(
        `${contentFields.triggers.description ?? ''} The list replaces the old one, and [] clears it.`,
      ),
    mergedItemIDs: z
      .array(itemIDField)
      .min(1)
      .max(MAX_MERGED_ITEMS, {
        error: `set mergedItemIDs to at most ${MAX_MERGED_ITEMS} IDs`,
      })
      .optional()
      .describe(
        'The items whose facts the new text now holds, so this item takes over their sources. They stay in use, so retire each with memory_retire after this.',
      ),
  })
  .refine((input) => Object.keys(input).length > 2, { error: 'set at least one field to change' });

export type EditInput = z.infer<typeof editInput>;
