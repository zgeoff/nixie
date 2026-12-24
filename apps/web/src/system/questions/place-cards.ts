import { isPutOff } from './is-put-off.ts';
import type { CardPart } from './pick-card-part.ts';
import { pickCardPart } from './pick-card-part.ts';
import type { QuestionCardView } from './pick-question-cards.ts';

// The part each card stands in. A card keeps its part from when the page first showed it, and one that
// comes later stands after all the others, so no card moves under your finger. A card that you put off
// joins those once its time comes. The cards that came or came back are in the order they came.
export function placeCards(
  cards: readonly QuestionCardView[],
  placed: ReadonlyMap<string, CardPart>,
  busyIDs: ReadonlySet<string>,
  nowMs: number,
): ReadonlyMap<string, CardPart> {
  const next = new Map(
    cards.map((card): [string, CardPart] => {
      const question = card.question;
      const held = placed.get(question.id);

      if (held === undefined) {
        const part = placed.size === 0 ? pickCardPart(question, nowMs) : 'new';

        return [question.id, part];
      }

      const isBack =
        held === 'later' &&
        card.outcome === null &&
        !isPutOff(question, nowMs) &&
        !busyIDs.has(question.id);

      const part = isBack ? 'back' : held;

      return [question.id, part];
    }),
  );

  const kept = [...placed].filter(([id, part]) => next.get(id) === part);

  return new Map([...kept, ...next]);
}
