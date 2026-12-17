import type { JsonObject } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { schedulingEventKinds, timerSubjectType } from '../constants.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import type {
  HandlerOutcome,
  TimerDeferredPayload,
  TimerFailedPayload,
  TimerFiredPayload,
  TimerReferences,
  TimerRow,
} from '../types.ts';
import { pickRetryAtMs } from './pick-retry-at-ms.ts';

// The event that ends one try, as scheduling appends it.
export interface TimerEnd {
  readonly kind: (typeof schedulingEventKinds)['failed' | 'deferred' | 'fired'];
  readonly subject: { readonly type: typeof timerSubjectType; readonly id: string };
  readonly references: TimerReferences;
  readonly payload: JsonObject;
}

export interface TimerCompletion {
  // The timer as the delivery read it, before the handler ran.
  readonly delivered: Pick<TimerRow, 'key' | 'setEventID' | 'attempts' | 'copies'>;

  // The timer after the handler ran, or undefined when the handler cancelled or erased it.
  readonly after: Pick<TimerRow, 'setEventID' | 'state'> | undefined;
  readonly outcome: HandlerOutcome;
  readonly nowMs: number;
}

// The event that closes one delivery, or null when the handler cancelled, erased or replaced the
// timer it was given, so its own change stands.
export function pickTimerCompletion(completion: TimerCompletion): TimerEnd | null {
  const delivered = completion.delivered;

  if (
    completion.after?.state !== 'pending' ||
    completion.after.setEventID !== delivered.setEventID
  ) {
    return null;
  }

  const attempt = delivered.attempts + 1;
  const subject = { type: timerSubjectType, id: delivered.key } as const;
  const retryAtMs = pickRetryAtMs(attempt, completion.nowMs);
  const references = buildTimerReferences(delivered.copies);

  return match(completion.outcome)
    .with({ kind: 'threw' }, (threw): TimerEnd => ({
      kind: schedulingEventKinds.failed,
      subject,
      references,
      payload: {
        key: delivered.key,
        setEventID: delivered.setEventID,
        attempt,
        error: threw.error,
        retryAtMs,
      } satisfies TimerFailedPayload,
    }))
    .with({ kind: 'returned', value: { kind: 'retry' } }, (returned): TimerEnd => ({
      kind: schedulingEventKinds.deferred,
      subject,
      references,
      payload: {
        key: delivered.key,
        setEventID: delivered.setEventID,
        attempt,
        reason: returned.value.reason,
        retryAtMs,
      } satisfies TimerDeferredPayload,
    }))
    .with({ kind: 'returned', value: { kind: 'done' } }, (): TimerEnd => ({
      kind: schedulingEventKinds.fired,
      subject,
      references,
      payload: {
        key: delivered.key,
        setEventID: delivered.setEventID,
        attempt,
      } satisfies TimerFiredPayload,
    }))
    .exhaustive();
}
