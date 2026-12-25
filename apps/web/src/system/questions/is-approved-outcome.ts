import { P, isMatching } from 'ts-pattern';
import type { CardOutcome } from './pick-question-cards.ts';

// Whether this page's answer approved the words on the card. A question that was already closed took
// none of them.
export function isApprovedOutcome(outcome: CardOutcome | null): boolean {
  return isMatching(
    {
      kind: 'answered',
      choice: 'approve',
      answer: { kind: P.union('answered', 'held', 'not-run') },
    },
    outcome,
  );
}
