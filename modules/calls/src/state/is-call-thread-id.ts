import { CALL_THREADS } from '../constants.ts';

export function isCallThreadID(threadID: string): boolean {
  return threadID.startsWith(CALL_THREADS);
}
