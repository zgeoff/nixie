import type { WireEvent } from '../../../system/types.ts';
import { conversationThreadID } from '../constants.ts';

const turnKinds: ReadonlySet<string> = new Set([
  'agent.input',
  'agent.tool-use-started',
  'agent.tool-use-ended',
  'agent.turn-ended',
]);

// Whether the event may change what the page shows of the conversation's turns.
export function isTurnEvent(event: WireEvent): boolean {
  return event.subject.id === conversationThreadID && turnKinds.has(event.eventKind);
}
