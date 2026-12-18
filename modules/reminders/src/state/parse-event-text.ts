import type { PayloadOpened } from '@heynixie/kernel';

export type EventText =
  | { readonly kind: 'present'; readonly text: string }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

// Reads one text field from an opened reminders event.
export function parseEventText(
  opened: PayloadOpened,
  eventID: string,
  field: 'text' | 'reason',
): EventText {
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
