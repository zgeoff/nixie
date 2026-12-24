import { z } from 'zod';
import type { TaskItemRow } from '../../types.ts';

// running: a turn of it works. waiting: it rests, waits for an answer or a card, or was interrupted,
// until something comes that wakes it. paused: the user holds it. limited: its run is at a limit. The rest have
// ended.
export const taskStatus = z.enum([
  'running',
  'waiting',
  'paused',
  'limited',
  'done',
  'failed',
  'stopped',
  'ended',
  'skipped',
]);

export interface OpenTaskFacts {
  readonly isPaused: boolean;
  readonly isAtLimit: boolean;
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

  if (facts.isAtLimit) {
    return 'limited';
  }

  return facts.isRunning ? 'running' : 'waiting';
}
