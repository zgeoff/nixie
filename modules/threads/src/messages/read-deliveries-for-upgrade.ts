import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';

interface DeliveryQuery {
  readonly sender: string;
  readonly inboxIDs: readonly string[];
  readonly keys: readonly string[];
}

// A kept message may already have been stored on an inbox. Include even hidden and erased
// receipts, so conversion cannot post another copy of something the reader cannot see.
export async function readDeliveriesForUpgrade(
  tx: Pick<ReadTx<ThreadsScope>, 'db' | 'fingerprint'>,
  query: DeliveryQuery,
) {
  if (query.keys.length === 0 || query.inboxIDs.length === 0) {
    return new Set<string>();
  }

  const byDigest = new Map(query.keys.map((key) => [tx.fingerprint(key), key]));

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select('sender_key')
    .where('sender', '=', query.sender)
    .where('thread_id', 'in', query.inboxIDs)
    .where('sender_key', 'in', [...byDigest.keys()])
    .execute();

  return new Set(rows.flatMap((row) => byDigest.get(row.sender_key) ?? []));
}
