import { SCHEDULE_SUBJECT } from './schedule-content.ts';
import { SCHEDULE_KINDS } from './schedule-projection.ts';
import type { SchedulePorts, ScheduleWriteTx, ScheduledThread } from './types.ts';
import { writeScheduleTimer } from './write-schedule-timer.ts';

export async function writeScheduleSet(
  tx: ScheduleWriteTx,
  timers: SchedulePorts['timers'] | null,
  content: ScheduledThread,
) {
  const subject = tx.newSubject(SCHEDULE_SUBJECT);

  await tx.append({
    kind: SCHEDULE_KINDS.set,
    subject,
    clear: { agentID: content.agentID },
    payload: { ...content },
  });

  if (timers !== null) {
    await writeScheduleTimer(tx, timers, subject.id, { when: content.when });
  }

  return subject.id;
}
