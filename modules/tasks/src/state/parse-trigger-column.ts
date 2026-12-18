import { parseTrigger } from '@heynixie/scheduling';
import type { Trigger } from '@heynixie/scheduling';
import invariant from 'tiny-invariant';

// The projection writes the column from a trigger the event parser accepted.
export function parseTriggerColumn(column: string): Trigger {
  const stored: unknown = JSON.parse(column);
  const parsed = parseTrigger(stored);

  invariant(parsed.kind === 'valid', 'tasks_jobs.trigger holds a trigger');

  return parsed.input;
}
