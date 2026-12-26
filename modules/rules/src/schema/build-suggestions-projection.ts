import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { SUGGESTION_ENDED_KIND, SUGGESTION_MADE_KIND } from '../suggest/constants.ts';
import { parseSuggestionEndedClear } from './parse-suggestion-ended-clear.ts';
import { parseSuggestionMadeClear } from './parse-suggestion-made-clear.ts';
import type { RulesTables } from './rules-tables.ts';

// Reads only the envelope, so a forget leaves how each suggestion ended.
export function buildSuggestionsProjection(): Projection<RulesTables> {
  return {
    name: 'rule-suggestions',
    version: 1,
    kinds: [SUGGESTION_MADE_KIND, SUGGESTION_ENDED_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_suggestions').execute();
    },
    apply: writeRow,
    forget: writeRow,
  };
}

type ProjectionDB = Parameters<Projection<RulesTables>['forget']>[0];

async function writeRow(db: ProjectionDB, event: EventEnvelope): Promise<void> {
  if (event.kind === SUGGESTION_MADE_KIND) {
    await db
      .insertInto('rules_suggestions')
      .values({
        suggestion_id: event.subject.id,
        event_id: event.eventID,
        answer_ids: JSON.stringify(parseSuggestionMadeClear(event.clear).answerIDs),
        ended: null,
        ended_at_ms: null,
      })
      .onConflict((conflict) => conflict.doNothing())
      .execute();

    return;
  }

  const clear = parseSuggestionEndedClear(event.clear);

  await db
    .updateTable('rules_suggestions')
    .set({ ended: clear.ended, ended_at_ms: clear.endedAtMs })
    .where('suggestion_id', '=', event.subject.id)
    .execute();
}
