import type { DueResult } from '@heynixie/scheduling';
import { match } from 'ts-pattern';
import type { ReminderEvent } from '../types.ts';

export type DeliveryOutcome =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string }
  | { readonly kind: 'threw'; readonly error: string };

export interface DeliveryStep {
  readonly event: ReminderEvent;
  readonly result: DueResult;
}

// Every try is recorded. Wait and failure keep the timer due with no cap, until the receiver
// accepts or the owner reschedules or cancels. Scheduling's retry reason is fixed text, because the
// receiver's own words belong only in the sealed reminders event.
export function pickDeliveryEvent(
  occurrenceID: string,
  outcome: DeliveryOutcome,
  attempt: number,
): DeliveryStep {
  return match(outcome)
    .returnType<DeliveryStep>()
    .with({ kind: 'accepted' }, (accepted) => ({
      event: {
        kind: 'reminders.delivered',
        payload: { occurrenceID, receipt: accepted.receipt, attempt },
      },
      result: { kind: 'done' },
    }))
    .with({ kind: 'wait' }, (wait) => ({
      event: { kind: 'reminders.waiting', payload: { occurrenceID, reason: wait.reason, attempt } },
      result: { kind: 'retry', reason: 'the receiver asked to wait' },
    }))
    .with({ kind: 'threw' }, (threw) => ({
      event: {
        kind: 'reminders.delivery-failed',
        payload: { occurrenceID, reason: threw.error, attempt },
      },
      result: { kind: 'retry', reason: 'the delivery failed' },
    }))
    .exhaustive();
}
