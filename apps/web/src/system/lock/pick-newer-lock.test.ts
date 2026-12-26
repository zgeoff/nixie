import { expect, test } from 'bun:test';
import { pickNewerLock } from './pick-newer-lock.ts';

test.each([
  [
    'the higher number',
    { lockNumber: 2 },
    { lockNumber: 3, isLocked: true },
    { lockNumber: 3, isLocked: true },
  ],
  ['a lock over none under one number', { isLocked: true }, {}, { isLocked: true }],
  [
    'the later deadline',
    { deadlineAtMs: 90_000 },
    { deadlineAtMs: 60_000 },
    { deadlineAtMs: 90_000 },
  ],
  [
    'the one deadline there is',
    { deadlineAtMs: null },
    { deadlineAtMs: 60_000 },
    { deadlineAtMs: 60_000 },
  ],
  ['no deadline when neither has one', {}, {}, {}],
])('it takes %s', (_name, first, second, expected) => {
  const lock = {
    sessionID: 'session-1',
    lockNumber: 2,
    isLocked: false,
    afterMinutes: 5,
    deadlineAtMs: null,
  };

  expect(pickNewerLock({ ...lock, ...first }, { ...lock, ...second })).toStrictEqual({
    ...lock,
    ...expected,
  });
});
