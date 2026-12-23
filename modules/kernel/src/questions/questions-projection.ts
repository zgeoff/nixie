import { parseStored } from '@heynixie/events';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { EventEnvelope, Projection } from '../core-tier/types.ts';
import { HELD_ANSWER_DROPPED } from '../holds/constants.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

const QUESTION_EVENT_KINDS = [
  'kernel.question-raised',
  'kernel.question-answered',
  'kernel.question-expired',
  'kernel.question-withdrawn',
  'kernel.question-put-off',
  'kernel.question-seen',
  HELD_ANSWER_DROPPED,
] as const;

export const QUESTIONS_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-questions',
  version: 4,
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
      const clear = parseStored(event.kind, QUESTION_SCHEMAS.raisedClear, event.clear);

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
          asked_at_ms: event.atMs,
          expires_at_ms: clear.expiresAtMs,
          expiry_source: clear.expirySource,
          answered_by: null,
          answered_presence_json: null,
          choice: null,
          withdrawn_by_json: null,
          closed_at_ms: null,
          raised_event_id: event.eventID,
          uses: clear.uses === undefined ? null : JSON.stringify(clear.uses),
          deadline_ms: clear.deadlineMs ?? null,
          later_until_ms: null,
          later_event_id: null,
          seen_at_ms: null,
        })
        .onConflict((conflict) => conflict.column('question_id').doNothing())
        .execute();
    })
    .with('kernel.question-answered', async () => {
      const clear = parseStored(event.kind, QUESTION_SCHEMAS.answeredClear, event.clear);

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
      parseStored(event.kind, QUESTION_SCHEMAS.expiredClear, event.clear);

      await db
        .updateTable('kernel_questions')
        .set({ state: 'expired', closed_at_ms: event.atMs })
        .where('question_id', '=', questionID)
        .execute();
    })
    .with('kernel.question-withdrawn', async () => {
      const clear = parseStored(event.kind, QUESTION_SCHEMAS.withdrawnClear, event.clear);

      await db
        .updateTable('kernel_questions')
        .set({ state: 'withdrawn', withdrawn_by_json: clear.byJSON, closed_at_ms: event.atMs })
        .where('question_id', '=', questionID)
        .execute();
    })
    .with('kernel.question-put-off', async () => {
      const clear = parseStored(event.kind, QUESTION_SCHEMAS.laterClear, event.clear);

      await db
        .updateTable('kernel_questions')
        .set({
          later_until_ms: clear.untilMs,
          later_event_id: event.eventID,
          asked_at_ms: clear.untilMs,
          expires_at_ms: clear.expiresAtMs,
          expiry_source: clear.expirySource,
        })
        .where('question_id', '=', questionID)
        .execute();
    })

    // The approval no longer fits the card, so the question is put to the user again.
    .with(HELD_ANSWER_DROPPED, async () => {
      const reopened = parseStored(event.kind, QUESTION_SCHEMAS.droppedClear, event.clear).reopened;

      if (reopened === undefined) {
        return;
      }

      await db
        .updateTable('kernel_questions')
        .set({
          asked_at_ms: reopened.atMs,
          expires_at_ms: reopened.expiresAtMs,
          expiry_source: reopened.expirySource,
        })
        .where('question_id', '=', questionID)
        .execute();
    })

    // Only the first time a card was on screen counts.
    .with('kernel.question-seen', async () => {
      const clear = parseStored(event.kind, QUESTION_SCHEMAS.seenClear, event.clear);

      await db
        .updateTable('kernel_questions')
        .set({ seen_at_ms: clear.atMs })
        .where('question_id', '=', questionID)
        .where('seen_at_ms', 'is', null)
        .execute();
    })
    .otherwise(() => {
      throw new Error(`the questions projection does not take ${event.kind}`);
    });
}
