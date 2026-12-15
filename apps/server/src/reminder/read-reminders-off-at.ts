import type { Log, LogTables } from '@heynixie/log/records';
import { z } from 'zod';

const start = z.object({ remindersOff: z.boolean().default(false) });

// Only a start with reminders explicitly off opens a gap. Older starts and ordinary
// downtime keep the scheduler's usual catch-up behaviour.
export async function readRemindersOffAt(
  writer: Log['writer'],
  dueMs: number,
  startedAtMs: number,
): Promise<boolean> {
  if (dueMs >= startedAtMs) {
    return false;
  }

  const row = await writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('payload')
    .where('kind', '=', 'server.started')
    .where('recorded_at', '<=', dueMs)
    .orderBy('sequence', 'desc')
    .limit(1)
    .executeTakeFirst();

  return row !== undefined && start.parse(JSON.parse(row.payload)).remindersOff;
}
