import { SYSTEM_FLAG, versioned } from '@heynixie/versions';
import { z } from 'zod';
import type { NotebookTables } from '../types.ts';

export const checklistItemSchema = z.object({
  text: z.string(),
  detail: z.string().nullable(),
  section: z.string().nullable(),
  isChecked: z.boolean(),
  isRemoved: z.literal(true).optional(),
});

export const noteContentSchema = z.object({
  title: z.string(),

  // null for a checklist
  body: z.string().nullable(),

  // null for a text. An item's number is its place from 1, and it never changes.
  checklist: z.array(checklistItemSchema).nullable(),
  tags: z.array(z.string()),
  isPrivate: z.boolean(),

  // setAtMs is when the date was given, so giving a restored note its old date again is a change.
  retire: z.object({ atMs: z.int(), setAtMs: z.int() }).nullable(),
});

// Each version holds the note's whole content, so every past version reads on its own. The
// notebook has no undo: an edit is the way back to an older text.
export const NOTEBOOK_NOTES = versioned<NotebookTables>()({
  owner: 'notebook',
  type: 'note',
  body: noteContentSchema,
  undo: false,
  flags: [SYSTEM_FLAG],
});
