import type { ReadTx } from '@heynixie/kernel';
import type { RemindersScope } from '../types.ts';
import { parseEventText } from './parse-event-text.ts';
import type { EventText } from './parse-event-text.ts';

// Opens one sealed reminders event and reads one text field from it. Text lives only in the
// event, so each read opens it; callers page on indexed columns first.
export async function readEventText(
  tx: ReadTx<RemindersScope>,
  eventID: string,
  field: 'text' | 'reason',
): Promise<EventText> {
  const opened = await tx.readPayload(eventID);

  return parseEventText(opened, eventID, field);
}
