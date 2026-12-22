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

  // it left the list with no answer from this page
  | { readonly kind: 'gone' };

export interface QuestionCardView {
  readonly question: Question;

  // null while the question still waits for the owner
  readonly outcome: CardOutcome | null;
}

// Every question this page showed, in the order it first showed them, then each new one, so no card
// moves while the user is about to press it. A question that leaves the list keeps its card, which
// says how it ended as far as this page knows.
export function pickQuestionCards(
  open: readonly Question[],
  seen: readonly Question[],
  tracked: readonly TrackedQuestion[],
): QuestionCardView[] {
  const answered = new Map(tracked.map((entry) => [entry.question.id, entry]));
  const waiting = new Map(open.map((question) => [question.id, question]));
  const shown = new Map([...seen, ...open].map((question) => [question.id, question]));

  return [...shown.values()].map((question) => {
    const entry = answered.get(question.id);
    const answer = entry?.answer;

    if (entry !== undefined && answer?.kind === 'answered' && !isRetryable(answer.answer)) {
      return { question: entry.question, outcome: answer };
    }

    if (waiting.has(question.id)) {
      return { question, outcome: null };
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
