import { parseTrigger } from '../schedule/parse/parse-trigger.ts';
import type { Trigger } from '../schedule/types.ts';

// A trigger from its plain shape, with the defaults the parser fills.
export function buildTrigger(value: unknown): Trigger {
  const parsed = parseTrigger(value);

  if (parsed.kind === 'invalid') {
    throw new Error(`not a trigger: ${parsed.issue}`);
  }

  return parsed.input;
}
