import { expect, test } from 'bun:test';
import { buildLateResult } from './build-late-result.ts';

test.each(['done', 'asked', 'withdrawn', 'diverged'] as const)(
  'it builds a result of the kind %s',
  (kind) => {
    expect(buildLateResult(kind).kind).toBe(kind);
  },
);
