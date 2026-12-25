import type { CardPart } from './pick-card-part.ts';
import { pickCardPart } from './pick-card-part.ts';
import type { QuestionCardView } from './pick-question-cards.ts';
import type { Question } from './types.ts';

export interface PartState {
  // the questions that the list holds now
  readonly open: readonly Question[];

  // the part that each card stood in last
  readonly held: ReadonlyMap<string, CardPart>;

  // the cards that you write on
  readonly busyIDs: ReadonlySet<string>;
  readonly nowMs: number;
}

// The part that each card stands in: where its question belongs now, or where the card stood last once
// the question left the list. A card that you write on stays where it is, because a move to another part
// would lose your words.
export function pickCardParts(
  cards: readonly QuestionCardView[],
  state: PartState,
): ReadonlyMap<string, CardPart> {
  const open = new Map(state.open.map((question) => [question.id, question]));

  return new Map(
    cards.map((card) => {
      const id = card.question.id;
      const drawn = open.get(id);
      const isWrittenOn = card.outcome === null && state.busyIDs.has(id);
      const held = drawn === undefined || isWrittenOn ? state.held.get(id) : undefined;

      return [id, held ?? pickCardPart(drawn ?? card.question, state.nowMs)];
    }),
  );
}
