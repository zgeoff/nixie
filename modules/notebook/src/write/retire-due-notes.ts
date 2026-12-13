import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { noteRetiredCodec } from '../record/note-retired-codec';
import type { NotebookContext, NotebookTables } from '../types';

// Recheck the date under the writer lock so an edit or forget can cancel a pending retirement.
export async function retireDueNotes(context: NotebookContext): Promise<void> {
  const nowMs = context.clock.now();

  const due = (db: Kysely<unknown>) =>
    db
      .$extendTables<NotebookTables>()
      .selectFrom('notebook_notes')
      .select('note_id')
      .where('state', '=', 'active')
      .where('retired_at', 'is', null)
      .where('retire_at', '<=', nowMs);

  if ((await due(context.log.writer.db).executeTakeFirst()) === undefined) {
    return;
  }

  await withWriteTransaction(context.log.writer, async (tx) => {
    const rows = await due(tx).orderBy('note_id').execute();

    if (rows.length === 0) {
      return;
    }

    await writeRecordsInTransaction(
      tx,
      context.log,
      rows.map((row) => ({
        kind: noteRetiredCodec.kind,
        definitions: context.definitions(),
        payload: noteRetiredCodec.encode({ note: row.note_id }),
      })),
    );
  });
}
