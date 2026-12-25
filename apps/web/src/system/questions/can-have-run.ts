import type { CardOutcome } from './pick-question-cards.ts';

// Whether nixie ran the action, or may have: another device can approve a question that this page
// only sees go.
export function canHaveRun(outcome: CardOutcome | null): boolean {
  return (
    outcome !== null &&
    (outcome.kind !== 'answered' ||
      ((outcome.answer.kind === 'answered' || outcome.answer.kind === 'closed') &&
        outcome.answer.result?.kind === 'done'))
  );
}
