import { parseTiming } from '../schedule/parse/parse-timing.ts';
import type { Timing } from '../schedule/types.ts';

// A timing from its plain shape, with the defaults the parser fills.
export function buildTiming(value: unknown): Timing {
  const parsed = parseTiming(value);

  if (parsed.kind === 'invalid') {
    throw new Error(`not a timing: ${parsed.issue}`);
  }

  return parsed.input;
}
