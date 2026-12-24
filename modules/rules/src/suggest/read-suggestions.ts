import type { ReadTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import { madeSuggestionSchema } from './constants.ts';
import { parseAnswerIDs } from './parse-answer-ids.ts';
import type { StoredSuggestion } from './types.ts';

// Each suggestion that is open, and each that ended since the time, or none of those for null.
export async function readSuggestions(
  tx: ReadTx<RulesScope>,
  endedSinceMs: number | null,
): Promise<readonly StoredSuggestion[]> {
  const rows = await tx.db
    .selectFrom('rules_suggestions')
    .selectAll()
    .where((eb) =>
      eb.or([
        eb('ended', 'is', null),
        ...(endedSinceMs === null ? [] : [eb('ended_at_ms', '>=', endedSinceMs)]),
      ]),
    )
    .orderBy('suggestion_id')
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.map((row) => {
    const opened = payloads.get(row.event_id);

    const made =
      opened?.kind === 'present' ? madeSuggestionSchema.safeParse(opened.payload) : undefined;

    return {
      suggestionID: row.suggestion_id,
      answerIDs: parseAnswerIDs(row.answer_ids),
      made: made?.success === true ? made.data : null,
      ended:
        row.ended === null || row.ended_at_ms === null
          ? null
          : { how: row.ended, atMs: row.ended_at_ms },
    };
  });
}
