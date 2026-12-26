import type { SubjectRef } from '../../core-tier/types.ts';
import type { WithdrawnBy } from '../../types.ts';

export interface WithdrawalCandidate {
  readonly actionID: string;
  readonly questionID: string;
  readonly reason: 'ruling' | 'unknown-send';
  readonly cause: readonly SubjectRef[];

  // What the action acts on, as its impact names it.
  readonly uses: readonly SubjectRef[];
  readonly isActionForgotten: boolean;
  readonly raisedEventErased: boolean;

  // The send it asks about has ended, so an answer would change nothing.
  readonly isSendOver: boolean;
}

// A stop or a forget of a subject in the cause takes a question, and so does a forget of what the
// action uses or opened. One about an unknown send stays, because it may have happened, and every
// read draws it again. A forget also takes questions it names, or whose event it erased.
export function isWithdrawnBy(by: WithdrawnBy, candidate: WithdrawalCandidate): boolean {
  // A change names its questions by what their actions use, and an asker names its own question,
  // so neither takes any by cause.
  if (by.kind === 'changed' || by.kind === 'asker') {
    return false;
  }

  if (by.kind === 'stop') {
    return candidate.reason !== 'unknown-send' && hasSubject(candidate.cause, by.cause);
  }

  const named = hasSubject(
    [
      { type: 'kernel.action', id: candidate.actionID },
      { type: 'kernel.question', id: candidate.questionID },
    ],
    by.subject,
  );

  const isUnknownSend = candidate.reason === 'unknown-send';
  const fromCause = !isUnknownSend && hasSubject(candidate.cause, by.subject);
  const fromUses = !isUnknownSend && hasSubject(candidate.uses, by.subject);
  const fromAction = !isUnknownSend && candidate.isActionForgotten;

  return (
    named ||
    fromCause ||
    fromUses ||
    fromAction ||
    candidate.raisedEventErased ||
    candidate.isSendOver
  );
}

function hasSubject(subjects: readonly SubjectRef[], target: SubjectRef): boolean {
  return subjects.some((subject) => subject.type === target.type && subject.id === target.id);
}
