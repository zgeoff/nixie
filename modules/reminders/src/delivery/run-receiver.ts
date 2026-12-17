import type { Deliver, DeliveryItem, Received } from '@heynixie/agent';
import { declined } from '@heynixie/kernel';
import type { Declined, WriteTx } from '@heynixie/kernel';
import type { RemindersScope } from '../types.ts';

// Runs as reminders' own port around the receiver's. A wait declines, so this port's savepoint
// rolls back whatever the receiver wrote before it asked to wait, and the message never posts.
export async function runReceiver(
  tx: WriteTx<RemindersScope>,
  deliver: Deliver,
  item: DeliveryItem,
): Promise<Received | Declined<Received>> {
  const received = await deliver(tx.wired, item);

  return received.kind === 'wait' ? declined(received) : received;
}
