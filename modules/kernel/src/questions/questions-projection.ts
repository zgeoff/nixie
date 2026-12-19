import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { EventEnvelope, Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

const QUESTION_EVENT_KINDS = [
  'kernel.question-raised',
  'kernel.question-answered',
  'kernel.question-expired',
  'kernel.question-withdrawn',
] as const;

export const QUESTIONS_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-questions',
  version: '2',
  kinds: QUESTION_EVENT_KINDS,
  reset: async (db) => {
    await db.deleteFrom('kernel_questions').execute();
  },
  apply: (db, event) => writeQuestionEvent(db, event),

  // Every row comes from clear fields, which an erasure keeps, so a forget writes what apply wrote
  // and a replay of an erased event gives the row the live path left.
  forget: (db, envelope) => writeQuestionEvent(db, envelope),
};

async function writeQuestionEvent(
  db: Transaction<KernelTables>,
  event: EventEnvelope,
): Promise<void> {
  const questionID = event.subject.id;

  await match(event.kind)
    .with('kernel.question-raised', async () => {
      const clear = QUESTION_SCHEMAS.raisedClear.parse(event.clear);

      invariant(event.shortID !== null, "the kernel mints a short ID on a question's first event");

      await db
        .insertInto('kernel_questions')
        .values({
          question_id: questionID,
          short_id: event.shortID,
          action_id: clear.actionID,
          reason: clear.reason,
          reason_json: clear.reasonJSON,
          send_id: clear.sendID,
          choices_json: clear.choicesJSON,
          description_version: clear.descriptionVersion,
          state: 'open',
          raised_at_ms: event.atMs,
          expires_at_ms: clear.expiresAtMs,
          expiry_source: clear.expirySource,
          answered_by: null,
          answered_presence_json: null,
          choice: null,
          withdrawn_by_json: null,
          closed_at_ms: null,
          raised_event_id: event.eventID,
          uses: clear.uses === undefined ? null : JSON.stringify(clear.uses),
        })
        .onConflict((conflict) => conflict.column('question_id').doNothing())
        .execute();
    })
    .with('kernel.question-answered', async () => {
      const clear = QUESTION_SCHEMAS.answeredClear.parse(event.clear);

      await db
        .updateTable('kernel_questions')
        .set({
          state: 'answered',
          choice: clear.choice,
          answered_by: clear.byActorID,
          answered_presence_json: clear.presenceJSON,
          closed_at_ms: event.atMs,
        })
        .where('question_id', '=', questionID)
        .execute();
    })
    .with('kernel.question-expired', async () => {
      QUESTION_SCHEMAS.expiredClear.parse(event.clear);

      await db
        .updateTable('kernel_questions')
        .set({ state: 'expired', closed_at_ms: event.atMs })
        .where('question_id', '=', questionID)
        .execute();
    })
    .with('kernel.question-withdrawn', async () => {
      const clear = QUESTION_SCHEMAS.withdrawnClear.parse(event.clear);

      await db
        .updateTable('kernel_questions')
        .set({ state: 'withdrawn', withdrawn_by_json: clear.byJSON, closed_at_ms: event.atMs })
        .where('question_id', '=', questionID)
        .execute();
    })
    .otherwise(() => {
      throw new Error(`the questions projection does not take ${event.kind}`);
    });
}
