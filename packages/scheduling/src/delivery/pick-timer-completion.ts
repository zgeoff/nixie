import type { Attempt, EventDraft } from '@heynixie/core';
import { match } from 'ts-pattern';
import { schedulingEventKinds, timerSubjectType } from '../constants.ts';
import type {
  DueResult,
  TimerDeferredPayload,
  TimerFailedPayload,
  TimerFiredPayload,
  TimerRow,
} from '../types.ts';
import { pickRetryAtMs } from './pick-retry-at-ms.ts';

export interface TimerCompletion {
  // The timer as the delivery read it, before the handler ran.
  readonly delivered: Pick<TimerRow, 'key' | 'setEventID' | 'attempts'>;

  // The timer after the handler ran, or undefined when the handler cancelled or erased it.
  readonly after: Pick<TimerRow, 'setEventID' | 'state'> | undefined;
  readonly outcome: Attempt<DueResult>;
  readonly nowMs: number;
}

// The event that closes one delivery, or null when the handler cancelled, erased or replaced the
// timer it was given, so its own change stands.
export function pickTimerCompletion(completion: TimerCompletion): EventDraft | null {
  const delivered = completion.delivered;

  if (
    completion.after?.state !== 'pending' ||
    completion.after.setEventID !== delivered.setEventID
  ) {
    return null;
  }

  const attempt = delivered.attempts + 1;
  const subject = { type: timerSubjectType, id: delivered.key };
  const retryAtMs = pickRetryAtMs(attempt, completion.nowMs);

  return match(completion.outcome)
    .with({ kind: 'threw' }, (threw): EventDraft => ({
      kind: schedulingEventKinds.failed,
      subject,
      payload: {
        key: delivered.key,
        setEventID: delivered.setEventID,
        attempt,
        error: threw.error,
        retryAtMs,
      } satisfies TimerFailedPayload,
    }))
    .with({ kind: 'returned', value: { kind: 'retry' } }, (returned): EventDraft => ({
      kind: schedulingEventKinds.deferred,
      subject,
      payload: {
        key: delivered.key,
        setEventID: delivered.setEventID,
        attempt,
        reason: returned.value.reason,
        retryAtMs,
      } satisfies TimerDeferredPayload,
    }))
    .with({ kind: 'returned', value: { kind: 'done' } }, (): EventDraft => ({
      kind: schedulingEventKinds.fired,
      subject,
      payload: {
        key: delivered.key,
        setEventID: delivered.setEventID,
        attempt,
      } satisfies TimerFiredPayload,
    }))
    .exhaustive();
}
