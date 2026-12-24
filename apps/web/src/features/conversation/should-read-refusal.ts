import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { WireEvent } from '../../system/types.ts';
import { pickField } from '../../system/utils/pick-field.ts';

// Whether the event may change which refused call the conversation shows, so a turn whose calls all go
// well never reads its transcript for it.
export function shouldReadRefusal(event: WireEvent, refusedActionID: string | null): boolean {
  return (
    event.eventKind === 'agent.tool-use-ended' &&
    event.subject.id === CONVERSATION_THREAD_ID &&
    (refusedActionID !== null || pickField(event.clear, 'outcome') === 'refused')
  );
}
