import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseGrantOfferedClear } from './parse-grant-offered-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseGrantOfferedClear({
    subjectType: 'tasks.task',
    subjectID: 't-1',
    stale: true,
  });

  expect(clear).toStrictEqual({ subjectType: 'tasks.task', subjectID: 't-1' });
});

test.each([
  [{ subjectID: 't-1' }, 'subjectType'],
  [{ subjectType: 'tasks.task' }, 'subjectID'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseGrantOfferedClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.grant-offered has no usable ${field}`,
  );
});
