import type { ReadTx } from '@heynixie/kernel';
import type { BackupsScope, NumberedSet } from '../types.ts';
import { toNumberedSet } from './to-numbered-set.ts';

export interface SetQuery {
  readonly states: readonly NumberedSet['state'][];
  readonly order: 'newest' | 'oldest';

  // Only sets with a higher number.
  readonly above?: number;

  // Only sets that the job answered for after this time.
  readonly receivedAfterMs?: number;

  // Only sets whose copy holds this position of the log.
  readonly minLogSeq?: number;
}

// The newest or the oldest set that fits, or null.
export async function readSet(
  tx: Pick<ReadTx<BackupsScope>, 'db'>,
  query: SetQuery,
): Promise<NumberedSet | null> {
  const direction = query.order === 'newest' ? 'desc' : 'asc';
  const receivedAfterMs = query.receivedAfterMs;

  const row = await tx.db
    .selectFrom('backups_sets')
    .selectAll()
    .where('state', 'in', query.states)
    .where('set_number', '>', query.above ?? 0)
    .where('log_seq', '>=', query.minLogSeq ?? 0)
    .$if(receivedAfterMs !== undefined, (sets) =>
      sets.where('received_at_ms', '>', receivedAfterMs ?? 0),
    )
    .orderBy('set_number', direction)
    .limit(1)
    .executeTakeFirst();

  return row === undefined ? null : toNumberedSet(row);
}
