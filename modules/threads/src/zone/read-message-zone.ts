import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { isTimeZone } from './is-time-zone.ts';

// The zone of the user's newest message on any thread that carries one, by the order they arrived in, or
// null. A zone the runtime can't format is passed over.
export async function readMessageZone(tx: ReadTx<ThreadsScope>): Promise<string | null> {
  const unknown: string[] = [];

  for (;;) {
    const newest = await tx.db
      .selectFrom('threads_zones')
      .select('zone')
      .where('zone', 'not in', unknown)
      .orderBy('seq', 'desc')
      .limit(1)
      .executeTakeFirst();

    if (newest === undefined || isTimeZone(newest.zone)) {
      return newest?.zone ?? null;
    }

    unknown.push(newest.zone);
  }
}
