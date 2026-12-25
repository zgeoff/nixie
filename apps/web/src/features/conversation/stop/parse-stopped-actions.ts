import type { WireEvent } from '../../../system/types.ts';
import { pickField } from '../../../system/utils/pick-field.ts';

// The actions that a Stop called queued sends of off, from the event it leaves, or none for any other.
export function parseStoppedActions(event: WireEvent): readonly string[] {
  const sends = pickField(event.clear, 'sends');

  if (event.eventKind !== 'conversation.stopped' || !Array.isArray(sends)) {
    return [];
  }

  return sends
    .map((send: unknown) => pickField(send, 'actionID'))
    .filter((actionID) => typeof actionID === 'string');
}
