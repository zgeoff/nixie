import { scheduleContent } from './schedule-content.ts';
import type { ScheduleReadTx, ScheduleRow, ScheduledThread } from './types.ts';

export async function readScheduleContent(
  tx: ScheduleReadTx,
  row: ScheduleRow,
): Promise<ScheduledThread | null> {
  const opened = await tx.readPayload(row.content_event_id);

  if (opened.kind !== 'present') {
    return null;
  }

  const content = scheduleContent.safeParse(opened.payload);

  return content.success ? content.data : null;
}
