import type { Worker } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import type { NotebookScope } from '../types.ts';

const EVERY_MS = 60_000;

// Retires each note whose date has passed. A note that can't be read stays as it is.
export function buildRetireWorker(): Worker<NotebookScope> {
  return {
    name: 'retire-due',
    runsWhileHeld: true,
    everyMs: EVERY_MS,
    work: async (ctx) => {
      await ctx.write(async (tx) => {
        const due = await tx.db
          .selectFrom('notebook_note_items as items')
          .innerJoin('notebook_notes as notes', 'notes.note_id', 'items.item_id')
          .select(['items.item_id', 'items.version'])
          .where('items.is_retired', '=', 0)
          .where('items.is_forgotten', '=', 0)
          .where('notes.retire_at_ms', '<=', ctx.atMs)
          .execute();

        for (const row of due) {
          const note = { type: NOTE_SUBJECT_TYPE, id: row.item_id } as const;

          const retired = await NOTEBOOK_NOTES.retire(tx, note, row.version);

          if (retired.kind === 'applied') {
            await tx.withdrawQuestions(note);
          }
        }
      });
    },
  };
}
