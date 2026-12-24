import type { ReadTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import { keptAnswerSchema } from './constants.ts';
import type { CountedAnswer } from './types.ts';

// The kept answers given since the time whose words are still there, oldest first.
export async function readCountedAnswers(
  tx: ReadTx<RulesScope>,
  sinceMs: number,
): Promise<readonly CountedAnswer[]> {
  const rows = await tx.db
    .selectFrom('rules_answers')
    .selectAll()
    .where('answered_at_ms', '>=', sinceMs)
    .orderBy('answered_at_ms')
    .orderBy('answer_id')
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.flatMap((row) => {
    const opened = payloads.get(row.event_id);

    const kept =
      opened?.kind === 'present' ? keptAnswerSchema.safeParse(opened.payload) : undefined;

    return kept?.success === true
      ? [
          {
            answerID: row.answer_id,
            choice: row.choice,
            atMs: row.answered_at_ms,
            kept: kept.data,
          },
        ]
      : [];
  });
}
