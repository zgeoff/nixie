import type { ReadTx } from '@heynixie/kernel';
import { pickAllowed } from '../runs/pick-allowed.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { collectTriggerListings } from './collect-trigger-listings.ts';
import type { TriggerDeps } from './types.ts';

export async function readTriggerListings(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
) {
  const thread = await readThreadRow(tx, threadID);

  const offers = deps.getKnown().offers;

  return thread === null
    ? []
    : collectTriggerListings(
        pickAllowed(thread, deps.operationsFor, (name) => offers.has(name)).triggers,
        offers,
      );
}
