import type { Projection } from '@heynixie/log/records';
import type { TasksTables } from '../../types';
import { parseTaskRecord } from '../record/parse-task-record';

export const timersProjection: Projection = {
  table: 'timers',
  keyColumn: 'timer_id',
  fold: async (tx, record) => {
    const parsed = parseTaskRecord(record);
    const db = tx.$extendTables<TasksTables>();

    if (parsed?.kind === 'task.step_committed' && parsed.timers.length > 0) {
      await db
        .insertInto('timers')
        .values(
          parsed.timers.map((timer) => ({
            timer_id: timer.timerID,
            task_id: parsed.taskID,
            due_at: timer.dueAt,
            set_sequence: record.sequence,
            fired_at: null,
            fired_sequence: null,
            withdrawn_sequence: null,
          })),
        )
        .execute();

      return parsed.timers.map((timer) => timer.timerID);
    }

    if (parsed?.kind === 'timer.fired') {
      await db
        .updateTable('timers')
        .set({ fired_at: parsed.firedAt, fired_sequence: record.sequence })
        .where('timer_id', '=', parsed.timerID)
        .execute();

      return [parsed.timerID];
    }

    if (
      (parsed?.kind === 'task.stopped' || parsed?.kind === 'task.closed') &&
      parsed.timerIDs.length > 0
    ) {
      await db
        .updateTable('timers')
        .set({ withdrawn_sequence: record.sequence })
        .where('timer_id', 'in', parsed.timerIDs)
        .execute();

      return parsed.timerIDs;
    }

    return [];
  },
};
