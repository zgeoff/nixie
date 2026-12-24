import { match } from 'ts-pattern';
import type {
  Answer,
  AskChoice,
  Description,
  Issue,
  Question,
  UnknownSendChoice,
} from '../../types.ts';
import { buildShownDescription } from './build-shown-description.ts';

// What answering it moves: the held action, a send's attempt, or a send whose outcome is unknown.
export type QuestionTarget = 'action' | 'attempt' | 'unknown-send';

export interface AnswerSnapshot {
  readonly state: Question['state']['kind'];
  readonly expiry: Question['expiry'];

  // The operation's own deadline, which putting the question off never passes.
  readonly deadlineMs: number | null;
  readonly target: QuestionTarget;
  readonly choices: Question['choices'];
}

export type AnswerChoice = Omit<Answer, 'questionID'>;

export interface AnswerFacts {
  readonly nowMs: number;
  readonly input: 'present' | 'erased' | { readonly unreadable: string };
  readonly current: Question['description'] | null;

  // False once it is too late to send again a send that may have gone.
  readonly canRetry: boolean;
}

export type AnswerStep =
  | { readonly kind: 'closed' }
  | { readonly kind: 'expire'; readonly source: 'operation' | 'policy' }
  | { readonly kind: 'withdraw-erased' }
  | { readonly kind: 'invalid'; readonly issues: readonly Issue[] }
  | { readonly kind: 'stale'; readonly current: Description }
  | { readonly kind: 'approve-action' }
  | { readonly kind: 'reject-action' }
  | { readonly kind: 'later'; readonly untilMs: number }
  | { readonly kind: 'attempt'; readonly choice: AskChoice }
  | { readonly kind: 'unknown-send'; readonly choice: UnknownSendChoice };

// The answer path and the claim under the writer both call this, so a late approval meets the same
// checks in the same order: closed, expired, input erased, choice and edits, then the description.
export function pickAnswerStep(
  question: AnswerSnapshot,
  answer: AnswerChoice,
  facts: AnswerFacts,
): AnswerStep {
  if (question.state !== 'open') {
    return { kind: 'closed' };
  }

  if (question.expiry !== null && facts.nowMs >= question.expiry.atMs) {
    return { kind: 'expire', source: question.expiry.source };
  }

  // The send of a forgotten action may have gone, so its question stays until the user settles it.
  if (facts.input === 'erased' && question.target !== 'unknown-send') {
    return { kind: 'withdraw-erased' };
  }

  const offered = question.choices.find((spec) => spec.choice === answer.choice);

  if (offered === undefined) {
    return invalid(
      ['choice'],
      `choose one of: ${question.choices.map((spec) => spec.choice).join(', ')}`,
    );
  }

  if (answer.choice === 'retry' && !facts.canRetry) {
    return invalid(['choice'], 'the time to send it again has passed');
  }

  if ((answer.edits ?? []).length > 0 && offered.takesEdits !== true) {
    return invalid(['edits'], `${answer.choice} takes no edits`);
  }

  if (answer.note !== undefined && answer.choice !== 'reject' && answer.choice !== 'later') {
    return invalid(['note'], `${answer.choice} takes no note`);
  }

  if (answer.choice === 'later' || answer.laterUntilMs !== undefined) {
    return pickLater(question, answer, facts.nowMs);
  }

  const described = pickDescriptionStep(question.target, answer, facts);

  return described ?? pickRoute(question.target, answer.choice);
}

function invalid(path: readonly (string | number)[], message: string): AnswerStep {
  return { kind: 'invalid', issues: [{ path, message }] };
}

// v1's cap on how far ahead a question may be put off.
const LATER_LIMIT_MS = 30 * 24 * 60 * 60 * 1000;

function pickLater(question: AnswerSnapshot, answer: AnswerChoice, nowMs: number): AnswerStep {
  const untilMs = answer.laterUntilMs;

  if (answer.choice !== 'later' || untilMs === undefined) {
    return invalid(['laterUntilMs'], 'later takes a time to ask again, and nothing else does');
  }

  if (untilMs <= nowMs) {
    return invalid(['laterUntilMs'], 'the time to ask again must be ahead');
  }

  if (untilMs - nowMs > LATER_LIMIT_MS) {
    return invalid(['laterUntilMs'], 'the time to ask again must be at most 30 days ahead');
  }

  return question.deadlineMs !== null && untilMs >= question.deadlineMs
    ? invalid(['laterUntilMs'], "the time to ask again must come before the action's deadline")
    : { kind: 'later', untilMs };
}

const CHOICES_THAT_RUN = new Set(['approve', 'retry', 'happened']);

// A choice that runs something needs the description the answerer saw to be the one drawn now, so
// nothing runs that the owner never read. A send that happened runs nothing once its action can't be
// described, so only then does that answer need no description.
function pickDescriptionStep(
  target: QuestionTarget,
  answer: AnswerChoice,
  facts: AnswerFacts,
): AnswerStep | null {
  if (!CHOICES_THAT_RUN.has(answer.choice)) {
    return null;
  }

  if (target === 'unknown-send') {
    const obstacle = pickDescriptionObstacle(facts);

    if (obstacle !== null) {
      return answer.choice === 'happened'
        ? null
        : invalid(['choice'], `${obstacle}, so its send can only be marked as happened or dropped`);
    }
  }

  if (typeof facts.input === 'object') {
    return invalid(
      ['choice'],
      `${facts.input.unreadable}, so the action can only be rejected or dropped`,
    );
  }

  const current = facts.current;

  if (current === null || current.kind === 'failed') {
    return invalid(
      ['choice'],
      'the action can no longer be described, so it can only be rejected or dropped',
    );
  }

  return current.version === answer.seenDescriptionVersion
    ? null
    : { kind: 'stale', current: buildShownDescription(current.value) };
}

// Why the action can't be described now, or null when it can.
function pickDescriptionObstacle(facts: AnswerFacts): string | null {
  if (facts.input === 'erased') {
    return 'the action was forgotten';
  }

  if (typeof facts.input === 'object') {
    return facts.input.unreadable;
  }

  return facts.current?.kind === 'drawn' ? null : 'the action can no longer be described';
}

function pickRoute(target: QuestionTarget, choice: string): AnswerStep {
  const misfit = invalid(['choice'], `${choice} does not fit this question`);

  return match([target, choice])
    .with(['action', 'approve'], () => ({ kind: 'approve-action' }) as const)
    .with(['action', 'reject'], () => ({ kind: 'reject-action' }) as const)
    .with(
      ['attempt', 'approve'],
      ['attempt', 'reject'],
      ([, askChoice]) => ({ kind: 'attempt', choice: askChoice }) as const,
    )
    .with(
      ['unknown-send', 'retry'],
      ['unknown-send', 'happened'],
      ['unknown-send', 'drop'],
      ([, sendChoice]) => ({ kind: 'unknown-send', choice: sendChoice }) as const,
    )
    .otherwise(() => misfit);
}
