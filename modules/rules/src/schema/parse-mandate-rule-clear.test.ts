import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseMandateRuleClear } from './parse-mandate-rule-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseMandateRuleClear({ actionID: 'a-1', version: 1, expiresAtMs: 9, stale: true });

  expect(clear).toStrictEqual({ actionID: 'a-1', version: 1, expiresAtMs: 9 });
});

test.each([
  [{ version: 1, expiresAtMs: 9 }, 'actionID'],
  [{ actionID: 'a-1', version: 1.5, expiresAtMs: 9 }, 'version'],
  [{ actionID: 'a-1', version: 1 }, 'expiresAtMs'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseMandateRuleClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.mandate-rule-written has no usable ${field}`,
  );
});
