import { isPutOff } from './is-put-off.ts';
import type { CardPart } from './pick-card-part.ts';
import { pickCardPart } from './pick-card-part.ts';
import type { QuestionCardView } from './pick-question-cards.ts';

export interface CardPlace {
  readonly part: CardPart;

  // the part it stood in first, which keeps a line for it once it came back
  readonly origin: Exclude<CardPart, 'back'>;

  // whether you put it off, here or elsewhere, and it has not come back
  readonly isAway: boolean;
}

export interface PlaceState {
  readonly placed: ReadonlyMap<string, CardPlace>;

  // whether these are the cards that the page opens with
  readonly isOpening: boolean;
  readonly busyIDs: ReadonlySet<string>;
  readonly nowMs: number;
}

// The place each card stands in. A card keeps its part from when the page first showed it, and one that
// comes later stands after all the others, so no card moves under your finger. A card that you put off
// joins those once its time comes. The cards that came or came back are in the order they came.
export function placeCards(
  cards: readonly QuestionCardView[],
  state: PlaceState,
): ReadonlyMap<string, CardPlace> {
  const next = new Map(
    cards.map((card): [string, CardPlace] => [card.question.id, pickPlace(card, state)]),
  );

  // A map keeps the order of its first entries, so a card that just came back goes to the end.
  const kept = [...state.placed].filter(([id, place]) => next.get(id)?.part === place.part);

  return new Map([...kept, ...next]);
}

function pickPlace(card: QuestionCardView, state: PlaceState): CardPlace {
  const question = card.question;
  const held = state.placed.get(question.id);

  const isAway =
    card.outcome === null
      ? isPutOff(question, state.nowMs)
      : card.outcome.kind === 'answered' && card.outcome.choice === 'later';

  if (held === undefined) {
    const part = state.isOpening ? pickCardPart(question, state.nowMs) : 'new';

    return { part, origin: part, isAway };
  }

  // A card that you write on waits with its return until you are done.
  if (held.isAway && !isAway && state.busyIDs.has(question.id)) {
    return held;
  }

  const isBack = held.isAway && !isAway && card.outcome === null && held.origin !== 'new';

  return { ...held, part: isBack ? 'back' : held.part, isAway };
}
