import type { DueTime } from '@heynixie/timers';
import { readScheduleContent } from './read-schedule-content.ts';
import { readScheduleRow } from './read-schedule-row.ts';
import { SCHEDULE_SUBJECT } from './schedule-content.ts';
import { SCHEDULE_KINDS } from './schedule-projection.ts';
import { SCHEDULE_TIMER_PREFIX } from './to-schedule-timer-key.ts';
import type { SchedulePorts, ScheduleWriteTx } from './types.ts';

// The ordinary opening, notice or held mark commits with the timer's progress. Throws roll back
// the handler's writes so the timers service can retry.
export async function writeDueSchedule(
  tx: ScheduleWriteTx,
  due: DueTime,
  ports: Pick<SchedulePorts, 'timers' | 'open' | 'writeHeldNotice'>,
): Promise<void> {
  const scheduleID = due.key.slice(SCHEDULE_TIMER_PREFIX.length);

  const row = await readScheduleRow(tx, scheduleID);

  if (row?.state !== 'scheduled') {
    return;
  }

  const content = await readScheduleContent(tx, row);

  const subject = { type: SCHEDULE_SUBJECT, id: scheduleID } as const;
  const key = `${scheduleID}/${String(due.dueAtMs)}`;

  const result =
    content === null
      ? ({ kind: 'unavailable', reason: 'The opening message could not be read.' } as const)
      : await ports.open(tx.wired, {
          agentID: content.agentID,
          author: content.author,
          setBy: content.setBy,
          originThreadID: content.originThreadID,
          message: content.message,
          scheduleID,
          dueAtMs: due.dueAtMs,
          key,
        });

  if (result.kind === 'unavailable') {
    await ports.timers.cancel(tx.wired, due.key);
    await tx.append({ kind: SCHEDULE_KINDS.held, subject, clear: { reason: result.reason } });

    await ports.writeHeldNotice(tx.wired, {
      scheduleID,
      agentID: row.agent_id,
      reason: result.reason,
      key,
    });
  } else if (content !== null && 'at' in content.when) {
    await tx.append({ kind: SCHEDULE_KINDS.opened, subject });
    await tx.withdrawQuestions(subject);
  }
}
