import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseLapseClear } from './parse-lapse-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseLapseClear({ version: 2, stale: true });

  expect(clear).toStrictEqual({ version: 2 });
});

test.each([
  [{}, 'version'],
  [{ version: 0 }, 'version'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseLapseClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.rule-lapsed has no usable ${field}`,
  );
});
