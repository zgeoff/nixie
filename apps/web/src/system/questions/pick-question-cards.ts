import { isBegunStop } from './is-begun-stop.ts';
import type { AnswerResult, Question } from './types.ts';

// How this page's answer to a question ended. failed means the answer got no reply nixie confirmed.
export type PageAnswer =
  | { readonly kind: 'answered'; readonly answer: AnswerResult; readonly choice: string }
  | { readonly kind: 'failed' };

export interface TrackedQuestion {
  readonly question: Question;
  readonly answer: PageAnswer;
}

export type CardOutcome =
  | { readonly kind: 'answered'; readonly answer: AnswerResult; readonly choice: string }
  | { readonly kind: 'unknown' }

  // nixie held this page's approval, and no longer does
  | { readonly kind: 'released' }

  // it left the list with no answer from this page
  | { readonly kind: 'gone' };

export interface QuestionCardView {
  readonly question: Question;

  // null while the question still waits for the owner
  readonly outcome: CardOutcome | null;

  // nixie refused the drawing on this card as stale, and the list doesn't hold the new one yet
  readonly isRedrawDue?: true;
}

// Every question this page showed, in the order it first showed them, then each new one. A card
// changes nothing while the user is about to press it: it takes a new drawing only once nixie
// refuses the one it shows as stale, and it stays when its question leaves the list.
export function pickQuestionCards(
  open: readonly Question[],
  seen: readonly Question[],
  tracked: readonly TrackedQuestion[],
): QuestionCardView[] {
  const answered = new Map(tracked.map((entry) => [entry.question.id, entry]));
  const waiting = new Map(open.map((question) => [question.id, question]));
  const seenIDs = new Set(seen.map((question) => question.id));

  const added = open.filter((question) => !seenIDs.has(question.id));

  return [...seen, ...added].map((question) => {
    const entry = answered.get(question.id);
    const answer = entry?.answer;
    const drawn = waiting.get(question.id);

    if (entry !== undefined && answer?.kind === 'answered' && !isRetryable(answer.answer)) {
      // A held approval leaves its question open until nixie acts on it.
      return answer.answer.kind === 'held' && drawn === undefined
        ? { question: entry.question, outcome: { kind: 'released' } }
        : { question: entry.question, outcome: answer };
    }

    if (drawn !== undefined) {
      if (!isRefused(question, entry)) {
        return { question, outcome: null };
      }

      return pickVersion(drawn) === pickVersion(question)
        ? { question, outcome: null, isRedrawDue: true }
        : { question: drawn, outcome: null };
    }

    return { question, outcome: { kind: answer?.kind === 'failed' ? 'unknown' : 'gone' } };
  });
}

// A stale answer, one nixie refused and one that ran nothing leave the question open for another
// answer, unless nixie stopped it after it may have begun.
function isRetryable(answer: AnswerResult): boolean {
  return (
    answer.kind === 'stale' ||
    answer.kind === 'invalid-edit' ||
    (answer.kind === 'not-run' && !isBegunStop(answer.result))
  );
}

// Whether nixie said that the drawing on this card is stale, which it can say before the list holds
// the new one.
function isRefused(shown: Question, entry: TrackedQuestion | undefined): boolean {
  return (
    entry?.answer.kind === 'answered' &&
    entry.answer.answer.kind === 'stale' &&
    pickVersion(entry.question) === pickVersion(shown)
  );
}

function pickVersion(question: Question): string | null {
  return question.description.kind === 'drawn' ? question.description.version : null;
}
