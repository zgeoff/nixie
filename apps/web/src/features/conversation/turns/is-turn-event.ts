import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { InboxID, WireEvent } from '../../../system/types.ts';

const turnKinds: ReadonlySet<string> = new Set([
  'agent.input',
  'agent.tool-use-started',
  'agent.tool-use-ended',
  'agent.turn-ended',
]);

// Whether the event may change what the page shows of the conversation's turns.
export function isTurnEvent(event: WireEvent, threadID: InboxID = CONVERSATION_THREAD_ID): boolean {
  return event.subject.id === threadID && turnKinds.has(event.eventKind);
}
