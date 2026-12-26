import type { StoredSuggestion } from './types.ts';

export interface AlikeAnswers {
  readonly key: string;
  readonly answerIDs: readonly string[];
}

// Whether the suggestion is about these alike answers. One whose words a forget erased is known by the
// answers it counts that are left.
export function isAlikeSuggestion(
  suggestion: Pick<StoredSuggestion, 'made' | 'answerIDs'>,
  alike: AlikeAnswers,
): boolean {
  return (
    suggestion.made?.alikeKey === alike.key ||
    suggestion.answerIDs.some((answerID) => alike.answerIDs.includes(answerID))
  );
}
