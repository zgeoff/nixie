import type { WriteTx } from '@heynixie/core';

// The named text field of one sealed event, or null once erased or damaged.
export function readEventText(tx: WriteTx, eventID: string, field: string): string | null {
  const opened = tx.readPayload(eventID);
  const text = opened.kind === 'present' ? opened.payload[field] : undefined;

  return typeof text === 'string' ? text : null;
}
