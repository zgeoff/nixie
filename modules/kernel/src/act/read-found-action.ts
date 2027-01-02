import { match } from 'ts-pattern';
import type { ActionResult } from '../types.ts';
import { CUT_OFF_REASON } from './constants.ts';
import type { OnceFlights } from './create-once-flights.ts';
import { readOnceReplay } from './read-once-replay.ts';
import type { OnceKey } from './read-once-replay.ts';
import { runUnderKey } from './run-under-key.ts';
import type { ActDeps, ActionAsker } from './types.ts';

export interface FindRequest {
  readonly key: OnceKey;
  readonly acceptsMarkedOutput?: boolean;

  readonly asker: ActionAsker;
}

// What the action under the key became, or null when none began, once any that runs in this process
// has ended. It compares no input, so an operation whose input schema changed since still finds it.
// A stop of the wait answers stopped.
export async function readFoundAction(
  deps: ActDeps,
  flights: OnceFlights,
  request: FindRequest,
  signal: AbortSignal,
): Promise<ActionResult | null> {
  const key = request.key;

  const ran = await runUnderKey(flights, key, signal, async () => {
    const replay = await deps.context.read((ktx) =>
      readOnceReplay(deps, ktx, key, {
        inputDigest: null,
        asker: request.asker,
        acceptsMarkedOutput: request.acceptsMarkedOutput === true,
      }),
    );

    // A key that never acted reads as unreachable inside the wait, and as null to the caller.
    return match(replay)
      .returnType<ActionResult>()
      .with({ kind: 'none' }, () => ({ kind: 'unreachable', operation: key.operation }))
      .with({ kind: 'unsettled' }, (unsettled) => ({
        kind: 'failed',
        actionID: unsettled.actionID,
        reason: CUT_OFF_REASON,
      }))
      .with({ kind: 'result' }, (result) => result.result)
      .exhaustive();
  });

  if (ran.kind === 'stopped') {
    return { kind: 'stopped', hasBegun: false };
  }

  return ran.result.kind === 'unreachable' ? null : ran.result;
}
