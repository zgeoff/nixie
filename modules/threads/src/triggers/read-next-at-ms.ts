import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope, Wait } from '../types.ts';
import type { TriggerDeps } from './types.ts';

// The next time the wait fires, as the feature that offers its trigger tells it, or null when it
// can't.
export function readNextAtMs(
  tx: Pick<ReadTx<ThreadsScope>, 'wired'>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  wait: Wait,
): Promise<number | null> {
  const offering = deps.getKnown().offers.get(wait.on)?.offering;

  if (offering?.options.readNextAtMs === undefined) {
    return Promise.resolve(null);
  }

  return offering.options.readNextAtMs(offering.getBinding().enterRead(tx.wired), wait);
}
