import { isPutOff } from './is-put-off.ts';
import { isRoutineQuestion } from './is-routine-question.ts';
import { isTapWait } from './is-tap-wait.ts';
import type { Question } from './types.ts';

// tap: an approved action that waits for your passkey. unknown: did it happen? later: you put it off,
// and its time has not come.
export type CardPart = 'tap' | 'unknown' | 'always' | 'routine' | 'later';

// The part of the page that a question belongs to now.
export function pickCardPart(question: Question, nowMs: number): CardPart {
  if (isPutOff(question, nowMs)) {
    return 'later';
  }

  if (isTapWait(question)) {
    return 'tap';
  }

  if (question.reason.kind === 'unknown-send') {
    return 'unknown';
  }

  return isRoutineQuestion(question) ? 'routine' : 'always';
}
