import type { Parsed } from '@heynixie/core';

export function parseDueAtMs(value: unknown): Parsed<number> {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    return { kind: 'invalid', issue: 'set dueAtMs to whole milliseconds since 1970-01-01T00:00Z' };
  }

  return { kind: 'valid', input: value };
}
