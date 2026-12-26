import { isBegunStop } from './is-begun-stop.ts';
import { isPutOff } from './is-put-off.ts';
import { pickDrawingVersion } from './pick-drawing-version.ts';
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

  // nixie held this page's answer, and no longer does
  | { readonly kind: 'released'; readonly choice: string }

  // it left the list with no answer from this page
  | { readonly kind: 'gone' };

export interface QuestionCardView {
  readonly question: Question;

  // null while the question still waits for the owner
  readonly outcome: CardOutcome | null;

  // nixie refused the drawing on this card as stale, and the list doesn't hold the new one yet
  readonly isRedrawDue?: true;
}

// Every question this page showed: those that wait, in the order of the list and as nixie draws them
// now, then those that ended, in the order the page showed them.
export function pickQuestionCards(
  open: readonly Question[],
  seen: readonly Question[],
  tracked: readonly TrackedQuestion[],
  nowMs: number,
): QuestionCardView[] {
  const answered = new Map(tracked.map((entry) => [entry.question.id, entry]));
  const openIDs = new Set(open.map((question) => question.id));
  const seenIDs = new Set(seen.map((question) => question.id));

  const views = new Map(
    [...open, ...seen.filter((question) => !openIDs.has(question.id))].map((question) => [
      question.id,
      openIDs.has(question.id)
        ? pickOpenCard(question, answered.get(question.id), nowMs)
        : pickEndedCard(question, answered.get(question.id)),
    ]),
  );

  const shownOrder = [...seenIDs, ...[...openIDs].filter((id) => !seenIDs.has(id))];

  return [
    ...[...views.values()].filter((view) => view.outcome === null),
    ...shownOrder.flatMap((id) => {
      const view = views.get(id);

      return view === undefined || view.outcome === null ? [] : [view];
    }),
  ];
}

// The card of a question that the list still holds.
function pickOpenCard(
  drawn: Question,
  entry: TrackedQuestion | undefined,
  nowMs: number,
): QuestionCardView {
  const answer = entry?.answer;

  if (
    entry === undefined ||
    answer?.kind !== 'answered' ||
    isApprovalOutdated(drawn, entry) ||
    isBack(drawn, entry, nowMs)
  ) {
    return { question: drawn, outcome: null };
  }

  if (!isRetryable(answer.answer)) {
    return { question: entry.question, outcome: answer };
  }

  // nixie can say that a drawing is stale before the list holds the new one
  const isRefused =
    answer.answer.kind === 'stale' &&
    pickDrawingVersion(entry.question) === pickDrawingVersion(drawn);

  return { question: drawn, outcome: null, ...(isRefused ? { isRedrawDue: true } : {}) };
}

// Whether nixie held this page's approval, and the approval no longer counts: the card reads
// differently since, or nixie dropped the approval, which starts the time to answer again.
function isApprovalOutdated(drawn: Question, entry: TrackedQuestion): boolean {
  return (
    entry.answer.kind === 'answered' &&
    entry.answer.answer.kind === 'held' &&
    (pickDrawingVersion(entry.question) !== pickDrawingVersion(drawn) ||
      entry.question.askedAtMs !== drawn.askedAtMs)
  );
}

// Whether the question this page put off waits again. Until the list is read after that answer, it
// still holds the time from before.
function isBack(drawn: Question, entry: TrackedQuestion, nowMs: number): boolean {
  return (
    entry.answer.kind === 'answered' &&
    entry.answer.choice === 'later' &&
    !isRetryable(entry.answer.answer) &&
    drawn.laterUntilMs !== null &&
    drawn.laterUntilMs !== entry.question.laterUntilMs &&
    !isPutOff(drawn, nowMs)
  );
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

// The card of a question that left the list.
function pickEndedCard(shown: Question, entry: TrackedQuestion | undefined): QuestionCardView {
  const answer = entry?.answer;

  if (entry === undefined || answer?.kind !== 'answered' || isRetryable(answer.answer)) {
    return { question: shown, outcome: { kind: answer?.kind === 'failed' ? 'unknown' : 'gone' } };
  }

  // A held answer leaves its question open until nixie acts on it.
  return answer.answer.kind === 'held'
    ? { question: entry.question, outcome: { kind: 'released', choice: answer.choice } }
    : { question: entry.question, outcome: answer };
}
