import { refuse } from '@heynixie/kernel';
import { readScheduleRow } from './read-schedule-row.ts';
import type { ScheduleReadTx } from './types.ts';

export async function readChangeableSchedule(tx: ScheduleReadTx, scheduleID: string) {
  const row = await readScheduleRow(tx, scheduleID);

  if (row === undefined) {
    return refuse({
      kind: 'unknown-schedule',
      sentence: 'Choose a schedule from threads_list_schedules.',
    } as const);
  }

  if (row.state === 'opened' || row.state === 'cancelled') {
    return refuse({
      kind: 'closed',
      sentence: 'This schedule has ended. Make a new schedule to open more threads.',
    } as const);
  }

  return { kind: 'found', row } as const;
}
