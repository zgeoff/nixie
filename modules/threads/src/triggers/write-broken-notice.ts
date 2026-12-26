import type { WriteTx } from '@heynixie/kernel';
import { THREADS_SERVICE, WAIT_BROKEN_TYPE } from '../constants.ts';
import { writeDelivery } from '../messages/write-delivery.ts';
import type { DeliveryFacts } from '../messages/write-delivery.ts';
import type { ThreadsScope } from '../types.ts';
import type { BrokenNotice } from './types.ts';

// Tells a thread, and wakes it, that a wait of its own does not fire now. A wait that mends can break
// again, so each notice has a key of its own.
export async function writeBrokenNotice(
  tx: WriteTx<ThreadsScope>,
  facts: DeliveryFacts,
  threadID: string,
  broken: BrokenNotice,
): Promise<void> {
  await writeDelivery(tx, facts, {
    threadID,
    sender: THREADS_SERVICE,
    type: WAIT_BROKEN_TYPE,
    delivery: {
      key: `wait-broken/${broken.waitID}/${tx.newID()}`,
      value: { waitID: broken.waitID, on: broken.on, reason: broken.reason },
      copies: [],
      wake: true,
    },
  });
}
