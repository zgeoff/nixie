import type { NoticeSentence } from '../types';

// The stop outranks the count, and a count of 0 with no stop says that nothing waits.
export function pickSentence(count: number, isStopStanding: boolean): NoticeSentence {
  if (isStopStanding) {
    return 'stop';
  }

  return count === 0 ? 'nothing' : 'items';
}
