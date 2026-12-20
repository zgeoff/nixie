import invariant from 'tiny-invariant';
import { parseJobTiming } from '../schedule/parse-job-timing.ts';
import type { JobTiming } from '../types.ts';

// The projection writes the column from a timing the event parser accepted.
export function parseTriggerColumn(column: string): JobTiming {
  const stored: unknown = JSON.parse(column);
  const parsed = parseJobTiming(stored);

  invariant(parsed.kind === 'valid', 'tasks_jobs.trigger holds a timing');

  return parsed.input;
}
