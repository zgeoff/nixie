import { isMatching } from 'ts-pattern';
import type { CardOutcome } from './pick-question-cards.ts';

// Whether this page's answer ran the action.
export function isDoneOutcome(outcome: CardOutcome | null): boolean {
  return isMatching(
    {
      kind: 'answered',
      choice: 'approve',
      answer: { kind: 'answered', result: { kind: 'done' } },
    },
    outcome,
  );
}
