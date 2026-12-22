import type { WireEvent } from '../../system/types.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { conversationThreadID, messageEventKinds } from './constants.ts';

// Whether the event adds a message to the conversation, and not to another thread, such as a task's.
export function isConversationMessage(event: WireEvent): boolean {
  return (
    messageEventKinds.includes(event.eventKind) &&
    pickField(event.clear, 'threadID') === conversationThreadID
  );
}
