import type { JsonObject } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { timerEventKinds, timerSubjectType } from '../constants.ts';
import type {
  HandlerOutcome,
  PassedTime,
  TimerFailedPayload,
  TimerFiredPayload,
  TimerRow,
} from '../types.ts';
import { pickRetryAtMs } from './pick-retry-at-ms.ts';

// The event that ends one try, as the timers service appends it.
export interface TimerEnd {
  readonly kind: (typeof timerEventKinds)['failed' | 'fired'];
  readonly subject: { readonly type: typeof timerSubjectType; readonly id: string };
  readonly clear?: JsonObject;
  readonly payload: JsonObject;
}

export interface TimerCompletion {
  // The timer as the delivery read it, before the handler ran.
  readonly delivered: Pick<TimerRow, 'key' | 'setEventID' | 'attempts'>;

  // The timer after the handler ran, or undefined when the handler cancelled or erased it.
  readonly after: Pick<TimerRow, 'setEventID' | 'state'> | undefined;
  readonly outcome: HandlerOutcome;

  // What to keep of a time that came late or passed, or null for one on time.
  readonly passed: PassedTime | null;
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

  return match(completion.outcome)
    .returnType<TimerEnd>()
    .with({ kind: 'threw' }, (threw) => ({
      kind: timerEventKinds.failed,
      subject,
      payload: {
        key: delivered.key,
        setEventID: delivered.setEventID,
        attempt,
        error: threw.error,
        retryAtMs: pickRetryAtMs(attempt, completion.nowMs),
      } satisfies TimerFailedPayload,
    }))
    .with({ kind: 'done' }, () => ({
      kind: timerEventKinds.fired,
      subject,
      clear: { passed: completion.passed === null ? null : { ...completion.passed } },
      payload: {
        key: delivered.key,
        setEventID: delivered.setEventID,
        attempt,
      } satisfies TimerFiredPayload,
    }))
    .exhaustive();
}
