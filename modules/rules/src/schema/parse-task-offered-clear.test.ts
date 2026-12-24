import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseTaskOfferedClear } from './parse-task-offered-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseTaskOfferedClear({ taskType: 'tasks.task', taskID: 't-1', stale: true });

  expect(clear).toStrictEqual({ taskType: 'tasks.task', taskID: 't-1' });
});

test.each([
  [{ taskID: 't-1' }, 'taskType'],
  [{ taskType: 'tasks.task' }, 'taskID'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseTaskOfferedClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.task-offered has no usable ${field}`,
  );
});
