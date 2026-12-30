import type { ThreadLogMessage } from '../../system/timeline/types.ts';
import type { MomentMessage } from './types.ts';

// Who wrote a message of a thread, as the conversation names them. The thread's own replies are nixie's.
export function formatEntrySpeaker(
  entry: MomentMessage | ThreadLogMessage,
  threadID: string,
): string {
  if (!('sentBy' in entry)) {
    return entry.who === 'user' ? 'You' : 'nixie';
  }

  if ('feature' in entry.sentBy) {
    return `nixie · ${entry.sentBy.feature}`;
  }

  if ('agentID' in entry.sentBy || 'reminderID' in entry.sentBy) {
    return 'reminderID' in entry.sentBy ? 'nixie · reminder' : 'nixie';
  }

  return entry.sentBy.thread === threadID ? 'nixie' : 'nixie · another thread';
}
