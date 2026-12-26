import { CALL_THREADS } from '../constants.ts';

// The call's own thread, apart from every fixed one such as the conversation.
export function toCallThreadID(callID: string): string {
  return `${CALL_THREADS}${callID}`;
}
