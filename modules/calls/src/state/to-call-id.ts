import { CALL_THREADS } from '../constants.ts';

// The call of one of the feature's threads.
export function toCallID(threadID: string): string {
  return threadID.slice(CALL_THREADS.length);
}
