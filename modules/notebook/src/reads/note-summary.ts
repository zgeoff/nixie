import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { heldItemFields } from '@heynixie/versions';
import { z } from 'zod';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { noteIDSchema, toNoteID } from '../notes/to-note-id.ts';
import type { NoteContent, NoteRow, NotebookScope } from '../types.ts';

export const noteSummary = z.strictObject({
  ...heldItemFields,
  noteID: noteIDSchema,
  shortID: z.string(),
  version: z.int(),
  editedAtMs: field.time(),
  isPrivate: z.boolean(),
  isRetired: z.boolean(),

  // how many notes link to it
  linkedFromCount: z.int(),
  title: z.string(),
  tags: z.array(z.string()),
  isChecklist: z.boolean(),
});

export type NoteSummary = z.infer<typeof noteSummary>;

export function buildNoteSummary(
  row: NoteRow,
  content: NoteContent,
  counts: ReadonlyMap<string, number>,
): NoteSummary {
  return {
    agentID: row.agentID,
    isSystem: row.isSystem,
    noteID: toNoteID(row.noteID),
    shortID: row.shortID,
    version: row.version,
    editedAtMs: row.editedAtMs,
    isPrivate: row.isPrivate,
    isRetired: row.isRetired,
    linkedFromCount: counts.get(row.noteID) ?? 0,
    title: content.title,
    tags: [...content.tags],
    isChecklist: content.checklist !== null,
  };
}

// How many notes link to each note.
export async function readLinkedFromCounts(
  tx: ReadTx<NotebookScope>,
  rows: ReadonlyMap<string, NoteRow>,
): Promise<ReadonlyMap<string, number>> {
  const links = await tx.db
    .selectFrom('notebook_links')
    .select(['from_id', 'to_id'])
    .distinct()
    .where('to_type', '=', NOTE_SUBJECT_TYPE)
    .execute();

  const counts = new Map<string, number>();

  for (const link of links) {
    if (rows.has(link.from_id)) {
      counts.set(link.to_id, (counts.get(link.to_id) ?? 0) + 1);
    }
  }

  return counts;
}
