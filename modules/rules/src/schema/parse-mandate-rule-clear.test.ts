import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseMandateRuleClear } from './parse-mandate-rule-clear.ts';

test('it reads which mandate wrote the rule, and drops every other field', () => {
  const clear = parseMandateRuleClear({ actionID: 'a-1', version: 1, expiresAtMs: 9 });

  expect(clear).toStrictEqual({ actionID: 'a-1', version: 1 });
});

test.each([
  [{ version: 1 }, 'actionID'],
  [{ actionID: 'a-1', version: 1.5 }, 'version'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseMandateRuleClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.mandate-rule-written has no usable ${field}`,
  );
});
