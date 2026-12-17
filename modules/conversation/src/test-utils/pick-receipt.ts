import type { Received } from '@heynixie/agent';

// The receipt of a delivery the conversation accepted. A delivery that waits throws with its reason,
// so a test reads the receipt with no branch of its own.
export function pickReceipt(received: Received): string {
  if (received.kind !== 'accepted') {
    throw new Error(`expected an accepted delivery, got one that waits: ${received.reason}`);
  }

  return received.receipt;
}
