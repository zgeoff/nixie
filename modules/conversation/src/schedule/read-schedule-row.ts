import type { ScheduleReadTx, ScheduleRow } from './types.ts';

export function readScheduleRow(
  tx: ScheduleReadTx,
  scheduleID: string,
): Promise<ScheduleRow | undefined> {
  return tx.db
    .selectFrom('conversation_schedules')
    .selectAll()
    .where('schedule_id', '=', scheduleID)
    .executeTakeFirst();
}
