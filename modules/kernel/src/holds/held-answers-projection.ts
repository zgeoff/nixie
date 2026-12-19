import type { Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { ANSWER_HELD, HELD_ANSWER_DROPPED, HOLD_KINDS } from './constants.ts';

// An answer is held until its question closes, however it closes, until the user puts the question
// off instead, or until it no longer stands. A restore drops every one, so an approval given before
// the copy is asked again.
export const HELD_ANSWERS_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-held-answers',
  version: '2',
  kinds: [
    ANSWER_HELD,
    HELD_ANSWER_DROPPED,
    HOLD_KINDS.restored,
    'kernel.question-answered',
    'kernel.question-expired',
    'kernel.question-withdrawn',
    'kernel.question-put-off',
  ],
  reset: async (db) => {
    await db.deleteFrom('kernel_held_answers').execute();
  },
  apply: async (db, event) => {
    if (event.kind === HOLD_KINDS.restored) {
      await db.deleteFrom('kernel_held_answers').execute();

      return;
    }

    await db
      .deleteFrom('kernel_held_answers')
      .where('question_id', '=', event.subject.id)
      .execute();

    if (event.kind === ANSWER_HELD) {
      await db
        .insertInto('kernel_held_answers')
        .values({ question_id: event.subject.id, event_id: event.eventID, at_ms: event.atMs })
        .execute();
    }
  },
  forget: async (db, event) => {
    await db.deleteFrom('kernel_held_answers').where('event_id', '=', event.eventID).execute();
  },
};
