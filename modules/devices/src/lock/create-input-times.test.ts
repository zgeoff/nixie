import { expect, test } from 'bun:test';
import { createInputTimes } from './create-input-times.ts';

function setupTest() {
  const inputs = createInputTimes();

  // Reads the lock of one browser, which locks itself after 30 minutes with no input.
  const readLockedBy = (minutesLater: number, lockNumber = 1) =>
    inputs.getLock(
      {
        session_id: 'session-1',
        lock_number: lockNumber,
        locked_at_ms: null,
        auto_lock_minutes: 30,
        last_input_at_ms: 100_000,
      },
      100_000 + minutesLater * 60_000,
    ).by;

  return { readLockedBy };
}

test('it keeps an idle lock that fell when the clock is set back', () => {
  const ctx = setupTest();
  const fell = ctx.readLockedBy(30);
  const setBack = ctx.readLockedBy(5);

  expect({ fell, setBack }).toStrictEqual({ fell: 'idle', setBack: 'idle' });
});

test('it opens again once an unlock gave the lock its next number', () => {
  const ctx = setupTest();
  const fell = ctx.readLockedBy(30);
  const unlocked = ctx.readLockedBy(5, 2);

  expect({ fell, unlocked }).toStrictEqual({ fell: 'idle', unlocked: 'open' });
});
