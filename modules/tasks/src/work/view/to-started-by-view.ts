import type { z } from 'zod';
import type { TaskRunRow } from '../../types.ts';
import type { startedByView } from './task-view.ts';

// What started the run, or null for a message or the task's own making.
export function toStartedByView(
  run: Pick<TaskRunRow, 'started_on' | 'due_at_ms' | 'is_late'>,
): z.infer<typeof startedByView> | null {
  return run.started_on === null
    ? null
    : { on: run.started_on, dueAtMs: run.due_at_ms, isLate: run.is_late === 1 };
}
