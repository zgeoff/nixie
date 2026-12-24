import { isBegunStop } from './is-begun-stop.ts';
import { isPutOff } from './is-put-off.ts';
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

// Every question this page showed, in the order it first showed them, then each new one. A card takes
// a new drawing only once nixie refuses the one it shows, no longer holds its approval, or a question
// put off here returns. So nothing changes under a press.
export function pickQuestionCards(
  open: readonly Question[],
  seen: readonly Question[],
  tracked: readonly TrackedQuestion[],
  nowMs: number,
): QuestionCardView[] {
  const answered = new Map(tracked.map((entry) => [entry.question.id, entry]));
  const waiting = new Map(open.map((question) => [question.id, question]));
  const seenIDs = new Set(seen.map((question) => question.id));

  const added = open.filter((question) => !seenIDs.has(question.id));

  return [...seen, ...added].map((question) => {
    const entry = answered.get(question.id);
    const answer = entry?.answer;
    const drawn = waiting.get(question.id);

    if (drawn !== undefined && isApprovalOutdated(drawn, entry)) {
      return { question: pickAskedAgain(drawn, question, entry), outcome: null };
    }

    if (drawn !== undefined && isBack(drawn, entry, nowMs)) {
      // From the return on, the card keeps the drawing it came back with.
      const isShown = question.laterUntilMs === drawn.laterUntilMs;

      return { question: isShown ? question : drawn, outcome: null };
    }

    if (entry !== undefined && answer?.kind === 'answered' && !isRetryable(answer.answer)) {
      // A held answer leaves its question open until nixie acts on it.
      return answer.answer.kind === 'held' && drawn === undefined
        ? { question: entry.question, outcome: { kind: 'released', choice: answer.choice } }
        : { question: entry.question, outcome: answer };
    }

    if (drawn !== undefined) {
      if (!isRefused(question, entry)) {
        return { question: pickPutOffTime(drawn, question), outcome: null };
      }

      return pickVersion(drawn) === pickVersion(question)
        ? { question, outcome: null, isRedrawDue: true }
        : { question: drawn, outcome: null };
    }

    return { question, outcome: { kind: answer?.kind === 'failed' ? 'unknown' : 'gone' } };
  });
}

// Whether nixie held this page's approval, and the approval no longer counts: the card reads
// differently since, or nixie dropped the approval, which starts the time to answer again.
function isApprovalOutdated(
  drawn: Question,
  entry: TrackedQuestion | undefined,
): entry is TrackedQuestion {
  return (
    entry?.answer.kind === 'answered' &&
    entry.answer.answer.kind === 'held' &&
    (pickVersion(entry.question) !== pickVersion(drawn) ||
      entry.question.askedAtMs !== drawn.askedAtMs)
  );
}

function pickVersion(question: Question): string | null {
  return question.description.kind === 'drawn' ? question.description.version : null;
}

// The new drawing in place of the approved one, then the card as the user sees it, so a later
// drawing never lands under a press. The same drawing takes the time to answer that starts again.
function pickAskedAgain(drawn: Question, shown: Question, entry: TrackedQuestion): Question {
  const version = pickVersion(shown);

  return version === pickVersion(entry.question) || version === pickVersion(drawn) ? drawn : shown;
}

// Whether the question this page put off waits again. Until the list is read after that answer, it
// still holds the time from before.
function isBack(drawn: Question, entry: TrackedQuestion | undefined, nowMs: number): boolean {
  return (
    entry?.answer.kind === 'answered' &&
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

// Whether nixie said that the drawing on this card is stale, which it can say before the list holds
// the new one.
function isRefused(shown: Question, entry: TrackedQuestion | undefined): boolean {
  return (
    entry?.answer.kind === 'answered' &&
    entry.answer.answer.kind === 'stale' &&
    pickVersion(entry.question) === pickVersion(shown)
  );
}

// The drawing on the card, with the time that you put the question off to since, on any device.
function pickPutOffTime(drawn: Question, shown: Question): Question {
  return shown.laterUntilMs === drawn.laterUntilMs
    ? shown
    : { ...shown, laterUntilMs: drawn.laterUntilMs };
}
