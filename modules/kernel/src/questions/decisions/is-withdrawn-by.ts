import type { SubjectRef } from '../../core-tier/types.ts';
import type { WithdrawnBy } from '../../types.ts';

export interface WithdrawalCandidate {
  readonly actionID: string;
  readonly questionID: string;
  readonly reason: 'ruling' | 'unknown-send' | 'refused-send';
  readonly cause: readonly SubjectRef[];
  readonly inputErased: boolean;
  readonly raisedEventErased: boolean;
}

// A stop or a forget of a subject in the cause takes a question, except one about an unknown send,
// which may have happened. A forget also takes questions it names, or whose input or event it erased.
export function isWithdrawnBy(by: WithdrawnBy, candidate: WithdrawalCandidate): boolean {
  // A change names its questions by what their actions use, so it takes none by cause.
  if (by.kind === 'changed') {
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

  const fromCause = candidate.reason !== 'unknown-send' && hasSubject(candidate.cause, by.subject);

  return named || fromCause || candidate.inputErased || candidate.raisedEventErased;
}

function hasSubject(subjects: readonly SubjectRef[], target: SubjectRef): boolean {
  return subjects.some((subject) => subject.type === target.type && subject.id === target.id);
}
