import { scheduleSchema } from '@heynixie/timers';
import type { FeatureTimers, SavedTiming } from '@heynixie/timers';
import { SCHEDULE_SUBJECT } from './schedule-content.ts';
import { toScheduleTimerKey } from './to-schedule-timer-key.ts';
import type { ScheduleWriteTx, ScheduledThread } from './types.ts';
import { writeScheduleSet } from './write-schedule-set.ts';

interface ImportedSchedule extends Omit<ScheduledThread, 'when'> {
  readonly previousKey: string;
  readonly timing: SavedTiming;
}

export async function writeImportedSchedule(
  tx: ScheduleWriteTx,
  timers: Pick<FeatureTimers, 'importTiming'>,
  input: ImportedSchedule,
): Promise<void> {
  const { previousKey, timing, ...content } = input;

  const when =
    timing.kind === 'at' ? { at: timing.at } : { schedule: scheduleSchema.parse(timing.schedule) };

  const id = await writeScheduleSet(tx, null, { ...content, when });

  await timers.importTiming(tx.wired, {
    key: toScheduleTimerKey(id),
    previousKey,
    timing,
    payload: {},
    subjects: [{ type: SCHEDULE_SUBJECT, id }],
  });
}
