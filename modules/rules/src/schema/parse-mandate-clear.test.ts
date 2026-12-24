import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseMandateClear } from './parse-mandate-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseMandateClear({
    actionID: 'a-1',
    ruleIDs: ['r-1'],
    expiresAtMs: 9,
    stale: true,
  });

  expect(clear).toStrictEqual({ actionID: 'a-1', ruleIDs: ['r-1'], expiresAtMs: 9 });
});

test.each([
  [{ ruleIDs: [], expiresAtMs: 9 }, 'actionID'],
  [{ actionID: 'a-1', expiresAtMs: 9 }, 'ruleIDs'],
  [{ actionID: 'a-1', ruleIDs: [] }, 'expiresAtMs'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseMandateClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.mandate-opened has no usable ${field}`,
  );
});
