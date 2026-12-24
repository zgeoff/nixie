import { suggestInputSchema } from './constants.ts';
import type { MadeSuggestion, SuggestInput } from './types.ts';

export function toSuggestInput(suggestionID: string, made: MadeSuggestion): SuggestInput {
  return suggestInputSchema.parse({
    suggestionID,
    body: made.body,
    approvals: made.answers.map((answer) => answer.atMs),
  });
}
