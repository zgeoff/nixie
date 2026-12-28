import type { ReadDb } from '@heynixie/kernel';
import type { TimerRow, TimersTables } from '../types.ts';
import { parseSubjects } from './parse-subjects.ts';

// Takes a feature transaction's read view or a projection's transaction: both select the same way.
export async function readTimer(
  db: ReadDb<TimersTables>,
  key: string,
): Promise<TimerRow | undefined> {
  const row = await db
    .selectFrom('timers_timers')
    .selectAll()
    .where('key', '=', key)
    .executeTakeFirst();

  return row === undefined
    ? undefined
    : {
        key: row.key,
        topic: row.topic,
        setEventID: row.set_event_id,
        dueAtMs: row.due_at_ms,
        nextTryAtMs: row.next_try_at_ms,
        attempts: row.attempts,
        state: row.state,
        subjects: parseSubjects(row.subjects),
      };
}
