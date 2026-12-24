import { isPutOff } from '../questions/is-put-off.ts';
import type { Question } from '../questions/types.ts';
import type { PageCard } from '../questions/use-question-cards.ts';

export interface PopupState {
  readonly cards: readonly PageCard[];
  readonly frontID: string | null;
  readonly dismissed: ReadonlySet<string>;

  // the cards whose answer is on its way
  readonly busyIDs: ReadonlySet<string>;
  readonly nowMs: number;
}

export interface PopupCard {
  // the card to show, or null for none
  readonly front: PageCard | null;

  // how many other cards wait
  readonly othersCount: number;
}

// The card that the pop-up shows. The one in front stays until you answer or dismiss it, so a newer one
// never lands under your finger, and it stays with how it ended until you go on. It goes when it was
// answered elsewhere, unless your own answer is still on its way. With none in front, the newest that waits comes.
export function pickPopupCard(state: PopupState): PopupCard {
  const shown = state.cards.filter((card) => !state.dismissed.has(buildDismissKey(card.question)));

  const waiting = shown.filter(
    (card) => card.outcome === null && !isPutOff(card.question, state.nowMs),
  );

  const kept = shown.find(
    (card) =>
      card.question.id === state.frontID &&
      (state.busyIDs.has(card.question.id) ||
        (card.outcome === null ? waiting.includes(card) : card.outcome.kind !== 'gone')),
  );

  const newest = waiting
    .toSorted((first, second) => second.question.raisedAtMs - first.question.raisedAtMs)
    .at(0);

  const front = kept ?? newest ?? null;

  return { front, othersCount: waiting.filter((card) => card !== front).length };
}

// What a dismissal hides: the question until the time you put it off to, so one that returns shows again.
export function buildDismissKey(question: Pick<Question, 'id' | 'laterUntilMs'>): string {
  return `${question.id} ${String(question.laterUntilMs ?? '')}`;
}
