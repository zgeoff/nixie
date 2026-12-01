import { createPlanLoginsHolder } from '@heynixie/models';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { TurnStop } from '../types';

// A stop on model spending that never stops a turn, with no stop behind it. A test sets the
// functions it checks.
export function buildStubTurnStop(overrides: Partial<TurnStop> = {}): TurnStop {
  return {
    clock: createFakeClock({ startMs: 1_000_000 }),
    planLogins: createPlanLoginsHolder(),
    checkTurns: () => Promise.resolve(),
    holdOnRoute: () => Promise.resolve(false),
    holdOnRefusal: () => Promise.resolve(false),
    ...overrides,
  };
}
