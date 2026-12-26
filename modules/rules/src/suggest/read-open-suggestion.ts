import type { ReadTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import { madeSuggestionSchema } from './constants.ts';
import type { MadeSuggestion } from './types.ts';

// What an open suggestion holds, or null for one that ended or that a forget erased.
export async function readOpenSuggestion(
  tx: ReadTx<RulesScope>,
  suggestionID: string,
): Promise<MadeSuggestion | null> {
  const row = await tx.db
    .selectFrom('rules_suggestions')
    .select('event_id')
    .where('suggestion_id', '=', suggestionID)
    .where('ended', 'is', null)
    .executeTakeFirst();

  const opened = row === undefined ? undefined : await tx.readPayload(row.event_id);
  const made = opened?.kind === 'present' ? madeSuggestionSchema.safeParse(opened.payload) : null;

  return made?.success === true ? made.data : null;
}
