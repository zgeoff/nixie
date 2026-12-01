import type { NoticeSentence } from '../types';

export function pickSentence(count: number, isStopStanding: boolean): NoticeSentence {
  if (isStopStanding) {
    return 'stop';
  }

  return count === 0 ? 'nothing' : 'items';
}
