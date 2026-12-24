import type { WriteTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import { DAY_MS } from './constants.ts';
import type { SuggestOptions } from './types.ts';

// Drops the words of each kept answer older than the window, or of every one when nixie suggests
// nothing.
export async function writeOldAnswersDropped(
  tx: WriteTx<RulesScope>,
  options: SuggestOptions | null,
): Promise<void> {
  const sinceMs = options === null ? tx.nowMs + 1 : tx.nowMs - options.windowDays * DAY_MS;

  const old = await tx.db
    .selectFrom('rules_answers')
    .select('answer_id')
    .where('answered_at_ms', '<', sinceMs)
    .execute();

  for (const row of old) {
    await tx.dropWords({ type: 'rules.answer', id: row.answer_id });
  }
}
