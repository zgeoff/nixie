import { toShownRule } from '../callers/to-shown-rule.ts';
import type { Callers } from '../types.ts';
import { suggestInputSchema } from './constants.ts';
import type { MadeSuggestion, SuggestInput } from './types.ts';

// The card that asks for a suggested rule holds it as you would write it.
export function toSuggestInput(
  suggestionID: string,
  made: MadeSuggestion,
  callers: Callers,
): SuggestInput {
  return suggestInputSchema.parse({
    suggestionID,
    body: toShownRule(made.body, callers),
    approvals: made.answers.map((answer) => answer.atMs),
  });
}
