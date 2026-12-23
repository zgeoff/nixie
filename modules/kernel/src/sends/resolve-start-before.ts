import type { AnyOperation } from '../types.ts';
import { SendFaultError } from './send-fault-error.ts';
import type { SendRow } from './types.ts';

type TimedRow = Pick<SendRow, 'answered_at_ms' | 'last_attempt_at_ms' | 'queued_at_ms'>;

// The time after which no attempt of the send starts, or null for none.
export function resolveStartBefore(
  send: Pick<NonNullable<AnyOperation['send']>, 'startBeforeMs'>,
  intent: unknown,
  row: TimedRow,
): number | null {
  if (send.startBeforeMs === undefined) {
    return null;
  }

  try {
    const atMs = send.startBeforeMs(intent, {
      queuedAtMs: row.queued_at_ms,
      approvedAtMs: row.answered_at_ms,
      startedAtMs: row.last_attempt_at_ms,
    });

    if (Number.isNaN(atMs)) {
      throw new TypeError('it gave no time');
    }

    return atMs;
  } catch (error) {
    throw new SendFaultError("the send's startBeforeMs", error);
  }
}
