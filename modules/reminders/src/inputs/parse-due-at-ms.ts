import type { Parsed } from '@heynixie/core';

// Takes any whole number, so set and reschedule can answer in-the-past for a time before now.
export function parseDueAtMs(value: unknown): Parsed<number> {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return { kind: 'invalid', issue: 'set dueAtMs to whole milliseconds since 1970-01-01T00:00Z' };
  }

  return { kind: 'valid', input: value };
}
