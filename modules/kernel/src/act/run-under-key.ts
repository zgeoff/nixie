import type { ActionResult } from '../types.ts';
import type { OnceFlights } from './create-once-flights.ts';
import type { OnceKey } from './read-once-replay.ts';

export type UnderKey =
  | { readonly kind: 'ran'; readonly result: ActionResult }
  | { readonly kind: 'stopped' };

// Waits while another call runs the key in this process, then takes it for the work. The look and
// the take run with no await between, so two calls never both take it.
export async function runUnderKey(
  flights: OnceFlights,
  key: OnceKey,
  signal: AbortSignal,
  work: () => Promise<ActionResult>,
): Promise<UnderKey> {
  for (;;) {
    const ended = flights.getEnd(key);

    if (ended === undefined) {
      return { kind: 'ran', result: await flights.take(key, work) };
    }

    const outcome = await waitForEnd(ended, signal);

    if (outcome === 'stopped') {
      return { kind: 'stopped' };
    }
  }
}

async function waitForEnd(ended: Promise<void>, signal: AbortSignal): Promise<'ended' | 'stopped'> {
  if (signal.aborted) {
    return 'stopped';
  }

  const aborted = Promise.withResolvers<'stopped'>();

  const onAbort = () => {
    aborted.resolve('stopped');
  };

  signal.addEventListener('abort', onAbort, { once: true });

  try {
    return await Promise.race([ended.then(() => 'ended' as const), aborted.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
