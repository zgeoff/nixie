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
  | { readonly kind: 'unknown' };

export interface QuestionCardView {
  readonly question: Question;

  // null while the question still waits for the owner
  readonly outcome: CardOutcome | null;
}

// Each open question, then each one this page answered. A question that leaves the list after a
// failed answer keeps its card, which says nixie never confirmed how it ended.
export function pickQuestionCards(
  open: readonly Question[],
  tracked: readonly TrackedQuestion[],
): QuestionCardView[] {
  const latest = new Map(tracked.map((entry) => [entry.question.id, entry]));
  const openIDs = new Set(open.map((question) => question.id));

  const waiting = open
    .filter((question) => {
      const answer = latest.get(question.id)?.answer;

      return answer === undefined || isAnswerable(answer);
    })
    .map((question) => ({ question, outcome: null }));

  const ended = [...latest.values()].flatMap((entry): QuestionCardView[] => {
    const answer = entry.answer;

    if (answer.kind === 'answered' && !isRetryable(answer.answer)) {
      return [{ question: entry.question, outcome: answer }];
    }

    return openIDs.has(entry.question.id) || answer.kind !== 'failed'
      ? []
      : [{ question: entry.question, outcome: { kind: 'unknown' } }];
  });

  return [...waiting, ...ended];
}

// A failed answer, a stale one, one nixie refused and one that ran nothing leave the question open for
// another answer, unless nixie stopped it after it may have begun.
function isAnswerable(answer: PageAnswer): boolean {
  return answer.kind === 'failed' || isRetryable(answer.answer);
}

function isRetryable(answer: AnswerResult): boolean {
  return (
    answer.kind === 'stale' ||
    answer.kind === 'invalid-edit' ||
    (answer.kind === 'not-run' && !isBegunStop(answer.result))
  );
}
