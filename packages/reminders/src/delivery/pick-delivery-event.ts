import { match } from 'ts-pattern';
import type { DueResult, ReminderEvent } from '../types.ts';

export type DeliveryOutcome =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string }
  | { readonly kind: 'threw'; readonly error: string };

export interface DeliveryStep {
  readonly event: ReminderEvent;
  readonly result: DueResult;
}

// Every try is recorded, so the reminder shows its true attempt count and last reason. Wait and
// failure keep the timer due: scheduling retries with its backoff (at most one try an hour) until
// the receiver accepts, or the owner reschedules or cancels. Neither has a cap.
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
      result: { kind: 'retry', reason: `receiver asked to wait: ${wait.reason}` },
    }))
    .with({ kind: 'threw' }, (threw) => ({
      event: {
        kind: 'reminders.delivery-failed',
        payload: { occurrenceID, reason: threw.error, attempt },
      },
      result: { kind: 'retry', reason: `receiver failed: ${threw.error}` },
    }))
    .exhaustive();
}
