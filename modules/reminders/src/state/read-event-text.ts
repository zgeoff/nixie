import type { ReadTx } from '@heynixie/kernel';
import type { RemindersScope } from '../types.ts';

export type EventText =
  | { readonly kind: 'present'; readonly text: string }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

// Opens one sealed reminders event and reads one text field from it. Text lives only in the
// event, so each read opens it; callers page on indexed columns first.
export async function readEventText(
  tx: ReadTx<RemindersScope>,
  eventID: string,
  field: 'text' | 'reason',
): Promise<EventText> {
  const opened = await tx.readPayload(eventID);

  if (opened.kind === 'erased') {
    return { kind: 'erased' };
  }

  if (opened.kind === 'damaged') {
    return { kind: 'damaged', detail: opened.detail };
  }

  const value = opened.payload[field];

  if (typeof value !== 'string') {
    return { kind: 'damaged', detail: `event ${eventID} has no ${field} text` };
  }

  return { kind: 'present', text: value };
}
