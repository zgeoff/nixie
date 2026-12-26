import type { ReadTx } from '@heynixie/kernel';
import type { PassedQuery, PassedTime, TimersScope } from '../types.ts';

const MAX_PASSED = 200;

// The times of a topic that came late or passed, the newest first.
export function readPassedTimes(
  tx: ReadTx<TimersScope>,
  query: PassedQuery,
): Promise<readonly PassedTime[]> {
  const prefix = query.keyPrefix ?? '';

  return tx.db
    .selectFrom('timers_passed')
    .select(['key', 'due_at_ms as dueAtMs', 'came_at_ms as cameAtMs', 'missed', 'reason'])
    .where('topic', '=', query.topic)
    .where('due_at_ms', '>=', query.sinceMs)
    .where((eb) => eb(eb.fn('substr', ['key', eb.val(1), eb.val(prefix.length)]), '=', prefix))
    .orderBy('due_at_ms', 'desc')
    .orderBy('key')
    .orderBy('event_id')
    .limit(MAX_PASSED)
    .execute();
}
