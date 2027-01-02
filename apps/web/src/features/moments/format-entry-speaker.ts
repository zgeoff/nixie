import type { ItemOwners } from '../../system/owners/types.ts';
import type { ThreadLogMessage } from '../../system/timeline/types.ts';
import type { MomentMessage } from './types.ts';

// Who wrote a message of a thread, as the conversation names them. The thread's own replies are
// nixie's, or an agent's where the message tells which one.
export function formatEntrySpeaker(
  entry: MomentMessage | ThreadLogMessage,
  threadID: string,
  agents: ItemOwners['options'] = [],
): string {
  if (!('sentBy' in entry)) {
    return entry.who === 'user' ? 'You' : 'nixie';
  }

  if ('feature' in entry.sentBy) {
    return `nixie · ${entry.sentBy.feature}`;
  }

  if ('agentID' in entry.sentBy) {
    const agentID = entry.sentBy.agentID;

    return agents.find((agent) => agent.agentID === agentID)?.label ?? 'nixie';
  }

  return entry.sentBy.thread === threadID ? 'nixie' : 'nixie · another thread';
}
