import type { ReadTx } from '@heynixie/kernel';
import type { DeliveredState, ThreadsScope } from '../types.ts';

export interface DeliveredQuery {
  // The feature that delivered them, which the service knows from the use.
  readonly sender: string;
  readonly threadID: string;
  readonly keys: readonly string[];
}

// What became of the feature's own messages, by key, with no entry for a key it never delivered.
export async function readDelivered(
  tx: ReadTx<ThreadsScope>,
  query: DeliveredQuery,
): Promise<Readonly<Record<string, DeliveredState>>> {
  if (query.keys.length === 0) {
    return {};
  }

  const digests = new Map(query.keys.map((key) => [tx.fingerprint(key), key]));

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['sender_key', 'is_forgotten'])
    .where('thread_id', '=', query.threadID)
    .where('sender', '=', query.sender)
    .where('sender_key', 'in', [...digests.keys()])
    .execute();

  const entries = rows.flatMap((row): [string, DeliveredState][] => {
    const key = digests.get(row.sender_key);

    return key === undefined ? [] : [[key, row.is_forgotten === 1 ? 'forgotten' : 'present']];
  });

  return Object.fromEntries(entries);
}
