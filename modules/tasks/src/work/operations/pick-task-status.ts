import { z } from 'zod';
import type { TaskItemRow } from '../../types.ts';

// running: a turn of it works. waiting: it rests, waits for an answer or a card, or was interrupted,
// until something comes that wakes it. paused: the user holds it. The rest have ended.
export const taskStatus = z.enum([
  'running',
  'waiting',
  'paused',
  'done',
  'failed',
  'stopped',
  'ended',
  'skipped',
]);

export interface OpenTaskFacts {
  readonly isPaused: boolean;
  readonly isRunning: boolean;
}

export function pickTaskStatus(
  state: TaskItemRow['state'],
  facts: OpenTaskFacts,
): z.infer<typeof taskStatus> {
  if (state !== 'open') {
    return state;
  }

  if (facts.isPaused) {
    return 'paused';
  }

  return facts.isRunning ? 'running' : 'waiting';
}
