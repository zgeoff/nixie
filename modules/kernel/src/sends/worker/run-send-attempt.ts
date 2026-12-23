import { NeedsUserError } from '../../authoring/needs-user-error.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { StillWorkingError } from '../../authoring/still-working-error.ts';
import type { AnyOperation, AttemptContext } from '../../types.ts';
import type { AttemptResult } from '../types.ts';

// One attempt, outside any transaction. A refusal error is the service saying no; any other throw or
// an abort leaves the outcome unknown, because the service may have acted.
export async function runSendAttempt(
  send: NonNullable<AnyOperation['send']>,
  intent: unknown,
  context: AttemptContext,
): Promise<AttemptResult<unknown>> {
  try {
    return { kind: 'sent', sent: await send.attempt(intent, context) };
  } catch (error) {
    if (error instanceof NeedsUserError) {
      return {
        kind: 'held',
        sentence: error.message,
        fields: error.fields,
        mayHaveChanged: error.mayHaveChanged,
      };
    }

    if (error instanceof StillWorkingError) {
      return { kind: 'working', lookAtMs: error.lookAtMs };
    }

    if (error instanceof SendRefusedError) {
      return {
        kind: 'refused',
        reason: error.message,
        canClear: error.canClear,
        retryAfterMs: error.retryAfterMs,
        mayHaveChanged: error.mayHaveChanged,
      };
    }

    return { kind: 'unknown', reason: error instanceof Error ? error.message : String(error) };
  }
}
