import type { z } from 'zod';
import type { TaskRunRow } from '../../types.ts';
import type { usedView } from './task-view.ts';

// What a run used. Its dollars are unknown, and never 0, while no request of it could be priced.
export function toUsedView(
  run: Pick<TaskRunRow, 'used_turns' | 'used_dollars' | 'unpriced'>,
): z.infer<typeof usedView> {
  return {
    turns: run.used_turns,
    dollars: run.unpriced > 0 && run.used_dollars === 0 ? null : run.used_dollars,
    unpriced: run.unpriced,
  };
}
