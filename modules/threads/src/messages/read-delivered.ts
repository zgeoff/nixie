import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsTables } from '../schema/types.ts';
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
): Promise<ReadonlyMap<string, DeliveredState>> {
  if (query.keys.length === 0) {
    return new Map();
  }

  const digests = new Map(query.keys.map((key) => [tx.fingerprint(key), key]));

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['sender_key', 'is_forgotten', 'state'])
    .where('thread_id', '=', query.threadID)
    .where('sender', '=', query.sender)
    .where('sender_key', 'in', [...digests.keys()])
    .execute();

  const entries = rows.flatMap((row): [string, DeliveredState][] => {
    const key = digests.get(row.sender_key);

    return key === undefined ? [] : [[key, pickDeliveredState(row)]];
  });

  return new Map(entries);
}

function pickDeliveredState(
  row: Pick<ThreadsTables['threads_messages'], 'is_forgotten' | 'state'>,
): DeliveredState {
  if (row.state === 'taken') {
    return 'present';
  }

  if (row.is_forgotten === 1) {
    return 'forgotten';
  }

  return row.state === 'shown' ? 'present' : 'unread';
}
