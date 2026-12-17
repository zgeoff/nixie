import { versioned } from '@heynixie/versions';
import { z } from 'zod';
import type { NotebookTables } from '../types.ts';

export const noteContentSchema = z.strictObject({
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  isPrivate: z.boolean(),
});

// Each version holds the note's whole content, so every past version reads on its own. The
// notebook has no undo: an edit is the way back to an older text.
export const NOTEBOOK_NOTES = versioned<NotebookTables>()({
  owner: 'notebook',
  type: 'note',
  body: noteContentSchema,
  undo: false,
});
