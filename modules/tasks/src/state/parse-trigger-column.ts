import invariant from 'tiny-invariant';
import { parseTrigger } from '../schedule/parse/parse-trigger.ts';
import type { Trigger } from '../schedule/types.ts';

// The projection writes the column from a trigger the event parser accepted.
export function parseTriggerColumn(column: string): Trigger {
  const stored: unknown = JSON.parse(column);
  const parsed = parseTrigger(stored);

  invariant(parsed.kind === 'valid', 'tasks_jobs.trigger holds a trigger');

  return parsed.input;
}
