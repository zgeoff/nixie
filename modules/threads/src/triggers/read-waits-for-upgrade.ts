import type { ReadTx } from '@heynixie/kernel';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';
import { readWaitMatch } from './read-wait-match.ts';

// Read by recorded ID, even when the old waiter is no longer installed. A forgotten wait supplies
// no match. Leave ended wait IDs and all hearing records in the log.
export async function readWaitsForUpgrade(tx: ReadTx<ThreadsScope>, waitIDs: readonly string[]) {
  if (waitIDs.length === 0) {
    return [];
  }

  const rows = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('wait_id', 'in', waitIDs)
    .orderBy('since_ms')
    .orderBy('wait_id')
    .execute();

  const waits = [];

  for (const row of rows) {
    const match = await readWaitMatch(tx, row);

    waits.push({
      id: row.wait_id,
      eventID: row.event_id,
      owner: row.owner,
      feature: row.feature,
      key: row.key,
      inboxID: row.thread_id,
      on: row.trigger_name,
      match,
      sinceMs: row.since_ms,
      untilMs: row.until_ms,
      windowMs: row.window_ms,
      lastWakeAtMs: row.last_wake_at_ms,
      lastWakeSetAtMs: row.last_wake_set_at_ms,
      goneSinceMs: row.gone_since_ms,
      broken: row.broken,
      cause: SUBJECT_LIST.parse(JSON.parse(row.cause)),
      isStanding: row.is_forgotten === 0 && (row.until_ms === null || row.until_ms > tx.nowMs),
    });
  }

  return waits;
}
