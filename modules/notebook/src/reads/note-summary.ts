import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { noteIDSchema, toNoteID } from '../notes/to-note-id.ts';
import type { NoteContent, NoteRow, NotebookScope, Reader } from '../types.ts';
import { isNoteShown } from './is-note-shown.ts';

const rowFields = {
  noteID: noteIDSchema,
  shortID: z.string(),
  version: z.int(),
  editedAtMs: field.time(),
  isPrivate: z.boolean(),
  isRetired: z.boolean(),

  // how many notes link to it
  linkedFromCount: z.int(),
} as const;

export const noteSummary = z.strictObject({
  kind: z.literal('note'),
  ...rowFields,
  title: z.string(),
  tags: z.array(z.string()),
  isChecklist: z.boolean(),
});

export const damagedSummary = z.strictObject({ kind: z.literal('damaged'), ...rowFields });

export type NoteSummary = z.infer<typeof noteSummary>;

export type DamagedSummary = z.infer<typeof damagedSummary>;

export function buildNoteSummary(
  row: NoteRow,
  content: NoteContent,
  counts: ReadonlyMap<string, number>,
): NoteSummary {
  return {
    kind: 'note',
    ...buildRowFields(row, counts),
    title: content.title,
    tags: [...content.tags],
    isChecklist: content.checklist !== null,
  };
}

export function buildDamagedSummary(
  row: NoteRow,
  counts: ReadonlyMap<string, number>,
): DamagedSummary {
  return { kind: 'damaged', ...buildRowFields(row, counts) };
}

function buildRowFields(row: NoteRow, counts: ReadonlyMap<string, number>) {
  return {
    noteID: toNoteID(row.noteID),
    shortID: row.shortID,
    version: row.version,
    editedAtMs: row.editedAtMs,
    isPrivate: row.isPrivate,
    isRetired: row.isRetired,
    linkedFromCount: counts.get(row.noteID) ?? 0,
  };
}

// How many notes link to each note, without the private ones for a reader who doesn't see them.
export async function readLinkedFromCounts(
  tx: ReadTx<NotebookScope>,
  reader: Reader,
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
    const source = rows.get(link.from_id);

    if (source !== undefined && isNoteShown(reader, source)) {
      counts.set(link.to_id, (counts.get(link.to_id) ?? 0) + 1);
    }
  }

  return counts;
}
