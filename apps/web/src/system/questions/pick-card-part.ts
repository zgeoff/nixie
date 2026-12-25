import { isPutOff } from './is-put-off.ts';
import { isRoutineQuestion } from './is-routine-question.ts';
import type { Question } from './types.ts';

// unknown: did it happen? later: you put it off, and its time has not come.
export type CardPart = 'unknown' | 'always' | 'routine' | 'later';

// The part of the page that a question belongs to now.
export function pickCardPart(question: Question, nowMs: number): CardPart {
  if (isPutOff(question, nowMs)) {
    return 'later';
  }

  if (question.reason.kind === 'unknown-send') {
    return 'unknown';
  }

  return isRoutineQuestion(question) ? 'routine' : 'always';
}
