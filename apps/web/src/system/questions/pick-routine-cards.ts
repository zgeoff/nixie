import { canApproveQuestion } from './can-approve-question.ts';
import { isRoutineQuestion } from './is-routine-question.ts';
import type { QuestionCardView } from './pick-question-cards.ts';
import type { Question } from './types.ts';

// The questions that one press can approve together: routine ones that wait now, whose card shows
// what nixie would run, and that you are not writing on.
export function pickRoutineCards(
  cards: readonly QuestionCardView[],
  busyIDs: ReadonlySet<string>,
): readonly Question[] {
  return cards
    .filter(
      (card) =>
        card.outcome === null &&
        card.isRedrawDue !== true &&
        card.question.laterUntilMs === null &&
        card.question.description.kind === 'drawn' &&
        card.question.choices.some((choice) => choice.choice === 'approve') &&
        canApproveQuestion(card.question) &&
        isRoutineQuestion(card.question) &&
        !busyIDs.has(card.question.id),
    )
    .map((card) => card.question);
}
