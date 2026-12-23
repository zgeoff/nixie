import type { ReminderRow } from '../types.ts';
import type { DuePayload } from './parse-due-payload.ts';

export type DueStep =
  | { readonly kind: 'deliver'; readonly row: ReminderRow }
  | { readonly kind: 'skip' };

// A timer can outlive what it was for: the reminder was forgotten, cancelled or already delivered.
// Each of those ends the timer without calling the receiver.
export function pickDueStep(row: ReminderRow | undefined, payload: DuePayload): DueStep {
  if (row === undefined) {
    return { kind: 'skip' };
  }

  if (payload.occurrenceID !== row.occurrence_id) {
    return { kind: 'skip' };
  }

  if (row.state === 'delivered' || row.state === 'cancelled') {
    return { kind: 'skip' };
  }

  return { kind: 'deliver', row };
}
