import { z } from 'zod';
import { MAX_ITEM_CHARS, MAX_ITEM_DETAIL_CHARS, MAX_SECTION_CHARS } from '../constants.ts';
import { buildLineField } from './note-fields.ts';

const text = buildLineField(MAX_ITEM_CHARS).describe(
  'What to check off, one line of up to 500 characters.',
);

const detail = buildLineField(MAX_ITEM_DETAIL_CHARS).describe(
  'More about the item, one line of up to 2,000 characters.',
);

const section = buildLineField(MAX_SECTION_CHARS).describe(
  'The heading the item stands under, up to 120 characters. Items with the same one stand together.',
);

const number = z.int().min(1).describe('The number that notebook_read shows for the item.');

export const checklistEntry = z.strictObject({
  text,
  detail: detail.optional(),
  section: section.optional(),
});

export const checklistChange = z.union([
  z.strictObject({ add: text, detail: detail.optional(), section: section.optional() }),
  z.strictObject({ check: number }),
  z.strictObject({ uncheck: number }),
  z
    .strictObject({ edit: number, text: text.optional(), detail: detail.nullable().optional() })
    .refine((change) => change.text !== undefined || change.detail !== undefined, {
      error: 'give the item a new text or detail',
    }),
  z.strictObject({ move: number, section: section.nullable() }),
  z.strictObject({ remove: number }),
]);

export type ChecklistChange = z.infer<typeof checklistChange>;
