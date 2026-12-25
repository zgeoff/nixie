import { isPutOff } from './is-put-off.ts';
import type { QuestionCardView } from './pick-question-cards.ts';

// The cards of a thread that can pop up over it: each one that you have not dismissed. Those that wait
// come first, the newest first, then those that ended, so an ended card shows what became of it only
// once none waits. One that you put off stays away until its time.
export function collectPopupCards<Card extends QuestionCardView>(
  cards: readonly Card[],
  dismissedIDs: ReadonlySet<string>,
  nowMs: number,
): readonly Card[] {
  return cards
    .filter(
      (card) =>
        !dismissedIDs.has(card.question.id) &&
        (card.outcome !== null || !isPutOff(card.question, nowMs)),
    )
    .toSorted(
      (first, second) =>
        Number(second.outcome === null) - Number(first.outcome === null) ||
        second.question.raisedAtMs - first.question.raisedAtMs,
    );
}
