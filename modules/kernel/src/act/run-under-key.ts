import invariant from 'tiny-invariant';
import type { ActionResult } from '../types.ts';
import { SELF_WAIT_REASON } from './constants.ts';
import type { OnceFlight, OnceFlights } from './create-once-flights.ts';
import type { OnceKey } from './read-once-replay.ts';

export type UnderKey =
  | { readonly kind: 'ran'; readonly result: ActionResult }
  | { readonly kind: 'stopped' };

// Waits while another call runs the key in this process, then takes it for the work. The look and
// the take run with no await between, so two calls never both take it. A call from inside the action
// it would wait for, such as from its prepare, would wait for good, so it is refused at once.
export async function runUnderKey(
  flights: OnceFlights,
  key: OnceKey,
  signal: AbortSignal,
  work: (flight: OnceFlight) => Promise<ActionResult>,
): Promise<UnderKey> {
  for (;;) {
    const entry = flights.pickEntry(key);

    if (entry.kind === 'free') {
      return { kind: 'ran', result: await flights.take(key, work) };
    }

    if (entry.kind === 'own') {
      return { kind: 'ran', result: refuseSelfWait(entry.flight) };
    }

    const outcome = await waitForEnd(entry.flight, signal);

    if (outcome === 'stopped') {
      return { kind: 'stopped' };
    }
  }
}

function refuseSelfWait(flight: OnceFlight): ActionResult {
  invariant(flight.actionID !== null, 'only a new action runs code that can repeat its key');

  return { kind: 'failed', actionID: flight.actionID, reason: SELF_WAIT_REASON };
}

async function waitForEnd(flight: OnceFlight, signal: AbortSignal): Promise<'ended' | 'stopped'> {
  if (signal.aborted) {
    return 'stopped';
  }

  const aborted = Promise.withResolvers<'stopped'>();

  const onAbort = () => {
    aborted.resolve('stopped');
  };

  signal.addEventListener('abort', onAbort, { once: true });

  try {
    return await Promise.race([flight.ended.then(() => 'ended' as const), aborted.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
