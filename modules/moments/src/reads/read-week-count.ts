import type { ReadTx } from '@heynixie/kernel';
import { WEEK_MS } from '../constants.ts';
import type { MomentScope } from '../types.ts';

export interface WeekCount {
  readonly total: number;
  readonly byConversation: number;
  readonly byTasks: number;

  // Those of the week that hold no reflection yet.
  readonly waitingForReflection: number;
}

// The moments kept in the last 7 days on every thread, the retired ones too.
export async function readWeekCount(
  tx: ReadTx<MomentScope>,
  conversationThreadID: string,
): Promise<WeekCount> {
  const rows = await tx.db
    .selectFrom('moments_stretches')
    .select(['thread_id', 'reflection_count'])
    .where('kept_at_ms', '>', tx.nowMs - WEEK_MS)
    .execute();

  const byConversation = rows.filter((row) => row.thread_id === conversationThreadID).length;

  return {
    total: rows.length,
    byConversation,
    byTasks: rows.length - byConversation,
    waitingForReflection: rows.filter((row) => row.reflection_count === 0).length,
  };
}
