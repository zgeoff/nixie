import { expect, test } from 'bun:test';
import { hasAnswered } from './has-answered.ts';

test.each([
  ['a wait for a reply that never woke', 'asker', null, false],
  ['a wait for a reply that woke as it was set', 'asker', 1000, true],
  ['a wait for a reply that woke later', 'asker', 2000, true],
  ['a wait for a reply that last woke before it was set for something else', 'asker', 999, false],
  ['a wait that a thread set itself and that woke', 'thread', 2000, false],
] as const)('it reads %s', (_case, owner, lastWakeAtMs, isAnswered) => {
  const row = { owner, last_wake_at_ms: lastWakeAtMs, since_ms: 1000 };

  expect(hasAnswered(row)).toBe(isAnswered);
});
