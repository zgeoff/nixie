import type { WriteTx } from '@heynixie/core';
import type { Due, DueResult } from '@heynixie/scheduling';

// A due handler that records the delivery and is done.
export function recordDelivery(tx: WriteTx, due: Due): DueResult {
  tx.append({
    kind: 'probe.delivered',
    subject: { type: 'probe', id: due.key },
    payload: { key: due.key, attempt: due.attempt, dueAtMs: due.dueAtMs, payload: due.payload },
  });

  return { kind: 'done' };
}
