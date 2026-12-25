import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseGrantOfferedClear } from './parse-grant-offered-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseGrantOfferedClear({
    subjectType: 'tasks.task',
    subjectID: 't-1',
    cause: [{ type: 'threads.thread', id: 'thread-1' }],
    stale: true,
  });

  expect(clear).toStrictEqual({
    subjectType: 'tasks.task',
    subjectID: 't-1',
    cause: [{ type: 'threads.thread', id: 'thread-1' }],
  });
});

test.each([
  [{ subjectID: 't-1', cause: [] }, 'subjectType'],
  [{ subjectType: 'tasks.task', cause: [] }, 'subjectID'],
  [{ subjectType: 'tasks.task', subjectID: 't-1' }, 'cause'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseGrantOfferedClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.grant-offered has no usable ${field}`,
  );
});
