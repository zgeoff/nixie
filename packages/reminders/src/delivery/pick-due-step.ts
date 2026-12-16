import type { JsonObject } from '@heynixie/core';
import type { ReminderRow } from '../types.ts';

export type DueStep =
  | { readonly kind: 'deliver'; readonly row: ReminderRow }
  | { readonly kind: 'skip'; readonly why: string };

// A timer can outlive what it was for: the reminder was forgotten, cancelled or already delivered.
// Each of those ends the timer without calling the receiver.
export function pickDueStep(row: ReminderRow | undefined, payload: JsonObject): DueStep {
  if (row === undefined) {
    return { kind: 'skip', why: 'no such reminder' };
  }

  if (payload['occurrenceID'] !== row.occurrence_id) {
    return { kind: 'skip', why: 'stale occurrence' };
  }

  if (row.state === 'delivered' || row.state === 'cancelled') {
    return { kind: 'skip', why: `reminder ${row.state}` };
  }

  return { kind: 'deliver', row };
}
