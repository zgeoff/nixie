import type { Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { ANSWER_KEPT } from './constants.ts';

// An answer is kept until its question closes, however it closes, or the user is asked again.
export const KEPT_ANSWERS_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-kept-answers',
  version: '2',
  kinds: [
    ANSWER_KEPT,
    'kernel.kept-answer-dropped',
    'kernel.question-answered',
    'kernel.question-expired',
    'kernel.question-withdrawn',
    'kernel.question-put-off',
  ],
  reset: async (db) => {
    await db.deleteFrom('kernel_kept_answers').execute();
  },
  apply: async (db, event) => {
    await db
      .deleteFrom('kernel_kept_answers')
      .where('question_id', '=', event.subject.id)
      .execute();

    if (event.kind === ANSWER_KEPT) {
      await db
        .insertInto('kernel_kept_answers')
        .values({ question_id: event.subject.id, event_id: event.eventID, at_ms: event.atMs })
        .execute();
    }
  },
  forget: async (db, event) => {
    await db.deleteFrom('kernel_kept_answers').where('event_id', '=', event.eventID).execute();
  },
};
