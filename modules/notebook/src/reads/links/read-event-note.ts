import type { ReadTx } from '@heynixie/kernel';
import type { NoteRow, NotebookScope } from '../../types.ts';
import { selectNoteRows, toNoteRow } from '../read-note-row.ts';

// The note an event belongs to: a notebook event about it, or a history record copied into it.
// undefined for an event outside the notebook.
export async function readEventNote(
  tx: ReadTx<NotebookScope>,
  eventID: string,
): Promise<NoteRow | undefined> {
  const row = await selectNoteRows(tx)
    .where((where) =>
      where.or([
        where(
          'notes.note_id',
          'in',
          tx.db
            .selectFrom('notebook_note_events')
            .select('note_id')
            .where('event_id', '=', eventID),
        ),
        where(
          'notes.note_id',
          'in',
          tx.db.selectFrom('notebook_copies').select('note_id').where('copied_from', '=', eventID),
        ),
      ]),
    )
    .limit(1)
    .executeTakeFirst();

  return row === undefined ? undefined : toNoteRow(row);
}
