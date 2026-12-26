import type { MomentMessage } from './types.ts';

// Who wrote a message of a thread, as the conversation names them. The thread's own replies are nixie's.
export function formatEntrySpeaker(entry: MomentMessage, threadID: string): string {
  if (!('sentBy' in entry)) {
    return entry.who === 'user' ? 'You' : 'nixie';
  }

  if ('feature' in entry.sentBy) {
    return `nixie · ${entry.sentBy.feature}`;
  }

  return entry.sentBy.thread === threadID ? 'nixie' : 'nixie · another task';
}
