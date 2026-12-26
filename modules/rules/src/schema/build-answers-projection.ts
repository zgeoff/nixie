import type { Projection } from '@heynixie/kernel';
import { ANSWER_KEPT_KIND } from '../suggest/constants.ts';
import { parseAnswerClear } from './parse-answer-clear.ts';
import type { RulesTables } from './rules-tables.ts';

// An answer whose words are gone, by a forget or by its age, no longer counts, so its row goes too.
export function buildAnswersProjection(): Projection<RulesTables> {
  return {
    name: 'rule-answers',
    version: 1,
    kinds: [ANSWER_KEPT_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_answers').execute();
    },
    apply: async (db, event) => {
      const clear = parseAnswerClear(event.clear);

      await db
        .insertInto('rules_answers')
        .values({
          answer_id: event.subject.id,
          event_id: event.eventID,
          choice: clear.choice,
          answered_at_ms: clear.answeredAtMs,
        })
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('rules_answers').where('answer_id', '=', event.subject.id).execute();
    },
  };
}
