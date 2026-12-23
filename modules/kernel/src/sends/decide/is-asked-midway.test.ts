import { expect, test } from 'bun:test';
import { isAskedMidway } from './is-asked-midway.ts';

test.each([
  { askedAtMs: 2000, heldBy: 'attempt', isMidway: true },
  { askedAtMs: 1000, heldBy: 'attempt', isMidway: true },
  { askedAtMs: 999, heldBy: 'attempt', isMidway: false },
  { askedAtMs: null, heldBy: 'attempt', isMidway: false },
  { askedAtMs: 2000, heldBy: 'ruling', isMidway: false },
] as const)(
  'it gives $isMidway for an attempt from 1000 when one asked midway at $askedAtMs and the $heldBy asked last',
  (row) => {
    expect(
      isAskedMidway({
        asked_midway_at_ms: row.askedAtMs,
        held_by: row.heldBy,
        last_attempt_at_ms: 1000,
      }),
    ).toBe(row.isMidway);
  },
);
