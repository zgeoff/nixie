import type { WriteTx } from '@heynixie/core';

export type EventText =
  | { readonly kind: 'present'; readonly text: string }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

// Opens one sealed reminders event and reads one text field from it. Text lives only in the
// event, so each read opens it; callers page on indexed columns first.
export function readEventText(tx: WriteTx, eventID: string, field: 'text' | 'reason'): EventText {
  const opened = tx.readPayload(eventID);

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
