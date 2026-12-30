import { sortValues } from '../utils/sort-values.ts';
import { isPutOff } from './is-put-off.ts';
import type { QuestionCardView } from './pick-question-cards.ts';

export interface PopupState {
  readonly dismissedIDs: ReadonlySet<string>;

  // the cards that popped up while they waited
  readonly poppedIDs: ReadonlySet<string>;
  readonly nowMs: number;
}

// The cards of a thread that can pop up over it. Those that wait come first, the newest first, then those
// that ended, so an ended card shows what became of it only once none waits. A card you put off stays
// away until its time, and one that ended before it popped up never shows.
export function collectPopupCards<Card extends QuestionCardView>(
  cards: readonly Card[],
  state: PopupState,
): readonly Card[] {
  return sortValues(
    cards.filter(
      (card) =>
        !state.dismissedIDs.has(card.question.id) &&
        (card.outcome === null
          ? !isPutOff(card.question, state.nowMs)
          : state.poppedIDs.has(card.question.id)),
    ),
    (first, second) =>
      Number(second.outcome === null) - Number(first.outcome === null) ||
      second.question.raisedAtMs - first.question.raisedAtMs,
  );
}
