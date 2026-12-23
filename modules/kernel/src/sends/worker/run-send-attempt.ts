import { NeedsUserError } from '../../authoring/needs-user-error.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { StillWorkingError } from '../../authoring/still-working-error.ts';
import type { AnyOperation, AttemptContext } from '../../types.ts';
import type { AttemptResult } from '../types.ts';

// What the attempt's network knows of its requests.
export interface AttemptRequests {
  // Whether one left, or may have.
  readonly hasLeft: () => boolean;

  // Whether the error is the network's own, or the secrets layer's, that the feature let through.
  readonly hasThrown: (error: unknown) => boolean;
}

// One attempt, outside any transaction. A refusal error is the service saying no; any other throw or
// an abort leaves the outcome unknown, because the service may have acted. The network refuses one
// request and knows nothing of what an earlier one did, so its refusal after one is unknown too.
export async function runSendAttempt(
  send: NonNullable<AnyOperation['send']>,
  intent: unknown,
  context: AttemptContext,
  requests: AttemptRequests,
): Promise<AttemptResult<unknown>> {
  try {
    return { kind: 'sent', sent: await send.attempt(intent, context) };
  } catch (error) {
    const isAfterRequest = requests.hasThrown(error) && requests.hasLeft();

    if (error instanceof NeedsUserError) {
      return {
        kind: 'held',
        sentence: error.message,
        fields: error.fields,
        mayHaveChanged: error.mayHaveChanged || isAfterRequest,
      };
    }

    if (error instanceof StillWorkingError) {
      return { kind: 'working', lookAtMs: error.lookAtMs };
    }

    if (error instanceof SendRefusedError && !isAfterRequest) {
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
