import type { WriteTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import { SUGGESTION_ENDED_KIND } from './constants.ts';
import type { SuggestionEnd } from './types.ts';

export interface EndedSuggestion {
  readonly suggestionID: string;
  readonly ended: SuggestionEnd;
  readonly atMs: number;
}

// Ends the suggestion once: a second end writes nothing. A withdrawal takes its card away too.
export async function writeSuggestionEnd(
  tx: WriteTx<RulesScope>,
  end: EndedSuggestion,
): Promise<void> {
  const subject = { type: 'rules.suggestion', id: end.suggestionID } as const;

  const open = await tx.db
    .selectFrom('rules_suggestions')
    .select('suggestion_id')
    .where('suggestion_id', '=', end.suggestionID)
    .where('ended', 'is', null)
    .executeTakeFirst();

  if (open === undefined) {
    return;
  }

  await tx.append({
    kind: SUGGESTION_ENDED_KIND,
    subject,
    clear: { ended: end.ended, endedAtMs: end.atMs },
  });

  if (end.ended === 'withdrawn') {
    await tx.withdrawQuestions(subject);
  }
}
