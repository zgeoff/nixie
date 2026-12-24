import { isPutOff } from './is-put-off.ts';
import { isRoutineQuestion } from './is-routine-question.ts';
import type { Question } from './types.ts';

// unknown: did it happen? new: it came while you looked at the page. back: the time you put it off to
// came while you looked.
export type CardPart = 'unknown' | 'always' | 'routine' | 'later' | 'new' | 'back';

// The part of the page that a question belongs to as the page opens.
export function pickCardPart(question: Question, nowMs: number): Exclude<CardPart, 'new' | 'back'> {
  if (isPutOff(question, nowMs)) {
    return 'later';
  }

  if (question.reason.kind === 'unknown-send') {
    return 'unknown';
  }

  return isRoutineQuestion(question) ? 'routine' : 'always';
}
