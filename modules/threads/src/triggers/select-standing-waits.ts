import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';

// The waits that stand now, oldest first: still within their time and not themselves forgotten.
// Every list, count and question about waits starts from this.
export function selectStandingWaits(tx: Pick<ReadTx<ThreadsScope>, 'db' | 'nowMs'>) {
  return tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('is_forgotten', '=', 0)
    .where((eb) => eb.or([eb('until_ms', 'is', null), eb('until_ms', '>', tx.nowMs)]))
    .orderBy('since_ms')
    .orderBy('wait_id');
}
