import type { ReadTx } from '@heynixie/kernel';
import type { HeldQuery } from '@heynixie/versions';
import { WEEK_MS } from '../constants.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { readHeldMoments } from './read-held-moments.ts';

export interface WeekCount {
  readonly total: number;

  // Those of the week that hold no reflection yet.
  readonly waitingForReflection: number;
}

// The moments within reach kept in the last 7 days on every thread, the retired ones too.
export async function readWeekCount(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'items'>,
  asker: HeldQuery,
): Promise<WeekCount> {
  const kept = await tx.db
    .selectFrom('moments_stretches')
    .select(['moment_id', 'reflection_count'])
    .where('kept_at_ms', '>', tx.nowMs - WEEK_MS)
    .execute();

  const held = await readHeldMoments(
    tx,
    parts,
    asker,
    kept.map((row) => row.moment_id),
  );

  const rows = kept.filter((row) => held.has(row.moment_id));

  return {
    total: rows.length,
    waitingForReflection: rows.filter((row) => row.reflection_count === 0).length,
  };
}
