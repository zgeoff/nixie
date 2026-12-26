import { declined } from '@heynixie/kernel';
import type { Declined, WriteTx } from '@heynixie/kernel';
import { writeDelivery } from '../messages/write-delivery.ts';
import type { DeliveryFacts } from '../messages/write-delivery.ts';
import type { ThreadsScope } from '../types.ts';
import type { HearRequest, HearTarget, Heard } from './types.ts';

// Delivers a firing to the thread that hears one wait. A refused delivery declines, so what the waiter
// opened for it rolls back with it, and so does a busy waiter, which hears the firing when it comes
// again.
export async function writeHearing(
  tx: WriteTx<ThreadsScope>,
  facts: DeliveryFacts,
  request: HearRequest,
): Promise<Heard | Declined<Heard>> {
  const target = request.target;
  const threadID = target.kind === 'thread' ? target.threadID : await readPicked(tx, target);

  if (threadID === null) {
    return { kind: 'skipped' };
  }

  if (typeof threadID !== 'string') {
    return declined<Heard>(threadID);
  }

  const delivered = await writeDelivery(tx, facts, {
    threadID,
    sender: request.sender,
    type: request.type,
    delivery: request.delivery,
  });

  return delivered.kind === 'accepted'
    ? { kind: 'delivered', threadID, delivered }
    : declined<Heard>({ kind: 'refused', threadID, refused: delivered.kind });
}

// The thread that a waiter picks for a firing, null for none, or busy.
async function readPicked(
  tx: WriteTx<ThreadsScope>,
  target: Extract<HearTarget, { readonly kind: 'waiter' }>,
): Promise<string | null | { readonly kind: 'busy' }> {
  const waiting = target.waiter.waiting;

  const picked = await waiting
    .getBinding()
    .runPort(tx.wired, (own) => waiting.options.onFired(own, target.fired));

  if (picked !== null && typeof picked !== 'string' && target.fired.whileRunning !== 'wait') {
    throw new Error(
      `${target.waiter.feature} answered busy to a trigger that is not kept for later; answer a thread or null`,
    );
  }

  return picked;
}
