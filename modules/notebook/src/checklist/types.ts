import { z } from 'zod';

const line = z
  .string()
  .min(1)
  .regex(/^[^\r\n]+$/u);

const section = line
  .max(120)
  .describe('A section heading. Items in the same section appear together.');

const text = line.max(500).describe('The item to check off, in one line.');
const note = line.max(2000).describe('An optional line of detail for the item.');
const number = z.int().positive().describe('The item number that notebook.read shows.');

export const checklistEntry = z.strictObject({
  text,
  section: section.exactOptional(),
  note: note.exactOptional(),
});

export const checklistBody = z.array(checklistEntry.extend({ checked: z.boolean() }));

export type ChecklistEntry = z.infer<typeof checklistEntry>;

export type ChecklistItem = z.infer<typeof checklistBody>[number];

export const checklistChange = z.union([
  z.strictObject({ add: text, section: section.exactOptional(), note: note.exactOptional() }),
  z.strictObject({ check: number }),
  z.strictObject({ uncheck: number }),
  z.strictObject({
    edit: number,
    text: text.exactOptional(),
    note: note.nullable().exactOptional(),
  }),
  z.strictObject({ move: number, section: section.nullable() }),
]);

export type ChecklistChange = z.infer<typeof checklistChange>;
